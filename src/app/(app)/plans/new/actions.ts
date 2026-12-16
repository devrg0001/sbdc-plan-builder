"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { requireRole, audit } from "@/lib/dal";
import { prisma, helperDb, withTenant } from "@/lib/db";
import { createPlanFromTemplate } from "@/rubric/instantiate";
import { upsertFacts } from "@/lib/plan-service";
import { advisorConfigured, ADVISOR_MODEL } from "@/lib/advisor/engine";

const NaicsSuggestion = z.object({
  suggestions: z.array(z.object({ code: z.string(), title: z.string(), why: z.string() })),
});
export type NaicsResult = { suggestions: z.infer<typeof NaicsSuggestion>["suggestions"]; error?: string };

/**
 * Suggests 2022 NAICS codes from the industry description only — no business name,
 * owner or location is sent. Suggestions are labelled as such; the owner picks or types one.
 */
export async function suggestNaics(industry: string): Promise<NaicsResult> {
  await requireRole("OWNER");
  const text = industry.trim().slice(0, 300);
  if (text.length < 3) return { suggestions: [], error: "Describe the industry first." };
  if (!advisorConfigured()) return { suggestions: [], error: "Suggestions need the AI advisor, which isn't configured. You can type a code or leave it blank." };
  try {
    const res = await new Anthropic().messages.parse({
      model: ADVISOR_MODEL,
      max_tokens: 2000,
      output_config: { effort: "low", format: zodOutputFormat(NaicsSuggestion) },
      messages: [
        {
          role: "user",
          content: `Suggest up to 3 six-digit 2022 NAICS codes that best fit this small business, best match first. Use only real 2022 NAICS codes and their official titles; if unsure, return fewer.\n\nBusiness description: ${text}`,
        },
      ],
    });
    return { suggestions: (res.parsed_output?.suggestions ?? []).filter((s) => /^\d{6}$/.test(s.code)).slice(0, 3) };
  } catch {
    return { suggestions: [], error: "Couldn't get suggestions right now. You can type a code or leave it blank." };
  }
}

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

export type IntakeState = { errors?: Record<string, string[] | undefined>; message?: string } | undefined;

const LEGAL_LABEL: Record<string, string> = {
  SOLE_PROPRIETORSHIP: "Sole proprietorship", PARTNERSHIP: "Partnership", LLC: "LLC", S_CORP: "S corporation", C_CORP: "C corporation", NONPROFIT: "Nonprofit", OTHER: "Other",
};

export async function createPlan(_prev: IntakeState, formData: FormData): Promise<IntakeState> {
  const user = await requireRole("OWNER");
  const parsed = Intake.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors };
  const d = parsed.data;
  if (d.track === "INVESTOR") return { message: "The investor track arrives in a later version. Choose the bank / SBA loan plan for now." };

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
    const plan = await createPlanFromTemplate(helperDb(), business.id, d.track);
    await upsertFacts(
      plan.id,
      [
        { key: "business.name", label: "business name", value: d.name, status: "confirmed" },
        { key: "business.city_state", label: "city and state", value: `${d.city}, ${d.state}`, status: "confirmed" },
        ...(d.legalForm !== "UNDECIDED" ? [{ key: "business.legal_form", label: "legal form", value: LEGAL_LABEL[d.legalForm], status: "confirmed" as const }] : []),
      ],
      user.id,
    );
    await audit(user, "plan.create", "plan", plan.id, { track: d.track });
    return plan.id;
  });
  redirect(`/plans/${planId}`);
}
