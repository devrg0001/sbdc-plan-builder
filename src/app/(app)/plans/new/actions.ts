"use server";

import { z } from "zod";
import { requireRole, audit } from "@/lib/dal";
import { prisma, helperDb, withTenant } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { upsertFacts } from "@/lib/plan-service";
import { advisorConfigured } from "@/lib/advisor/engine";
import { naicsSuggestions, type NaicsPick } from "@/lib/quickstart";
import { DETAIL_KEYS, isDetailKey, normaliseUrl } from "@/lib/quickstart-shared";
import { maskIdentifiers } from "@/lib/redact";

export type NaicsResult = { suggestions: NaicsPick[]; error?: string };

/**
 * Suggests 2022 NAICS codes from the industry description only — no business name,
 * owner or location is sent. Suggestions are labelled as such; the owner picks or types one.
 */
export async function suggestNaics(industry: string): Promise<NaicsResult> {
  await requireRole("OWNER");
  if (industry.trim().length < 3) return { suggestions: [], error: "Describe the industry first." };
  if (!advisorConfigured()) return { suggestions: [], error: "Suggestions need the AI advisor, which isn't configured. You can type a code or leave it blank." };
  try {
    return { suggestions: await naicsSuggestions(industry) };
  } catch {
    return { suggestions: [], error: "Couldn't get suggestions right now. You can type a code or leave it blank." };
  }
}

/** A detail from the quick start as the owner left it on the review screen. */
const DetailIn = z.object({
  key: z.string(),
  value: z.string().trim().min(1).max(2000),
  source: z.enum(["OWNER", "DOCUMENT", "RESEARCH"]),
  decision: z.enum(["confirmed", "later", "wrong"]),
  edited: z.boolean(),
  page: z.object({ url: z.string().url().max(2000), title: z.string().max(300).nullable(), snippet: z.string().max(600) }).nullable(),
});

const Intake = z.object({
  name: z.string().trim().min(2, "Enter the business name.").max(120),
  stage: z.enum(["IDEA", "STARTUP", "EXISTING", "EXPANSION", "ACQUISITION"]),
  industry: z.string().trim().min(3, "Describe what the business does.").max(300),
  naicsCode: z.string().trim().regex(/^(\d{6})?$/, "NAICS codes are six digits.").optional(),
  naicsTitle: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2, "Enter the city.").max(80),
  state: z.string().trim().length(2, "Use the two-letter state code.").toUpperCase(),
  legalForm: z.enum(["SOLE_PROPRIETORSHIP", "PARTNERSHIP", "LLC", "S_CORP", "C_CORP", "NONPROFIT", "OTHER", "UNDECIDED"]),
  track: z.enum(["LENDING", "INVESTOR"]),
});

export type IntakeState = { errors?: Record<string, string[] | undefined>; message?: string; planId?: string } | undefined;

const LEGAL_LABEL: Record<string, string> = {
  SOLE_PROPRIETORSHIP: "Sole proprietorship", PARTNERSHIP: "Partnership", LLC: "LLC", S_CORP: "S corporation", C_CORP: "C corporation", NONPROFIT: "Nonprofit", OTHER: "Other",
};

export async function createPlan(_prev: IntakeState, formData: FormData): Promise<IntakeState> {
  const user = await requireRole("OWNER");
  const { details: rawDetails, intro: rawIntro, ...fields } = Object.fromEntries(formData);
  const parsed = Intake.safeParse(fields);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
  const d = parsed.data;
  let details: z.infer<typeof DetailIn>[] = [];
  try {
    details = z.array(DetailIn).max(40).parse(typeof rawDetails === "string" && rawDetails ? JSON.parse(rawDetails) : []);
  } catch {
    return { message: "Something went wrong with the details we found. Reload the page and try again." };
  }
  const intro = typeof rawIntro === "string" ? maskIdentifiers(rawIntro.trim().slice(0, 20_000)).text || null : null;

  const planId = await withTenant(user.orgId, async () => {
    const business = await prisma.business.create({
      data: {
        orgId: user.orgId,
        name: d.name,
        stage: d.stage,
        industry: d.industry,
        naicsCode: d.naicsCode || null,
        naicsTitle: d.naicsCode ? d.naicsTitle || null : null,
        city: d.city,
        state: d.state,
        legalForm: d.legalForm,
        members: { create: { userId: user.id } },
      },
    });
    // Each query commits on its own, so if anything below fails, remove the half-made business
    // (plan, facts and sources cascade) rather than leave an empty plan in the owner's list.
    try {
      const plan = await createPlanFromTemplate(helperDb(), business.id, d.track);
      if (intro) await prisma.plan.update({ where: { id: plan.id }, data: { intro } });
      await upsertFacts(
        plan.id,
        [
          { key: "business.name", label: "business name", value: d.name, status: "confirmed" },
          { key: "business.city_state", label: "city and state", value: `${d.city}, ${d.state}`, status: "confirmed" },
          ...(d.legalForm !== "UNDECIDED" ? [{ key: "business.legal_form", label: "legal form", value: LEGAL_LABEL[d.legalForm], status: "confirmed" as const }] : []),
        ],
        user.id,
      );
      const kept = await saveQuickStartDetails(plan.id, details, user.id);
      await audit(user, "plan.create", "plan", plan.id, { track: d.track, quickStart: kept });
      return plan.id;
    } catch (err) {
      await prisma.business.delete({ where: { id: business.id } }).catch(() => {});
      throw err;
    }
  });
  return { planId };
}

/**
 * Details the owner kept on the quick-start review: ticked ones are confirmed; ones left for
 * later go in as proposals the owner confirms in the workspace; "not right" ones are dropped.
 * A web detail keeps the page it came from as a source; an edited value is the owner's own.
 */
async function saveQuickStartDetails(planId: string, details: z.infer<typeof DetailIn>[], actorId: string) {
  const kept: Record<string, string> = {};
  const seen = new Set<string>();
  for (const x of details) {
    if (x.decision === "wrong" || !isDetailKey(x.key) || seen.has(x.key)) continue;
    seen.add(x.key);
    let value = maskIdentifiers(x.value).text;
    if (x.key === "business.website") value = normaliseUrl(value) ?? value;
    const source = x.edited ? "OWNER" : x.source;
    let citationId: string | null = null;
    const pageUrl = x.page ? normaliseUrl(x.page.url) : null;
    if (source === "RESEARCH" && x.page && pageUrl) {
      const publisher = new URL(pageUrl).hostname.replace(/^www\./, "");
      const c = await prisma.citation.create({ data: { planId, url: pageUrl, title: x.page.title, publisher, snippet: x.page.snippet, provider: "web_search" } });
      citationId = c.id;
    }
    await upsertFacts(planId, [{ key: x.key, label: DETAIL_KEYS[x.key], value, status: x.decision === "confirmed" ? "confirmed" : "proposed", source, citationId }], actorId);
    kept[x.key] = `${source.toLowerCase()}:${x.decision}`;
  }
  return kept;
}
