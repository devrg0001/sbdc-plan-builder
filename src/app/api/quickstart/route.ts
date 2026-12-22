import { prisma, withTenant } from "@/lib/db";
import { apiUser } from "@/lib/api-user";
import { audit } from "@/lib/dal";
import { advisorConfigured } from "@/lib/advisor/engine";
import { lookupBusiness, naicsSuggestions, readStarter, type LookupResult, type NaicsPick, type StarterBasics } from "@/lib/quickstart";
import { MAX_UPLOAD_BYTES } from "@/lib/extraction/files";
import type { Detail } from "@/lib/quickstart-shared";

export const runtime = "nodejs";
export const maxDuration = 180;

const MAX_FILES = 5;
const PER_HOUR = 20;

export interface QuickStartResponse {
  basics: StarterBasics;
  details: Detail[];
  lookup: LookupResult | null;
  naics: NaicsPick[];
  notes: string[];
}

/**
 * Quick start: reads what the owner typed or said and any files they dropped, then (if they
 * ticked it) looks the business up on the web by name and town. Saves nothing about the plan;
 * the owner checks the result on the review screen. Files are read here only to pull the basics
 * out; the browser uploads them again to the plan once it exists, where they're stored encrypted.
 */
export async function POST(req: Request) {
  const user = await apiUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (user.role !== "OWNER") return Response.json({ error: "Only business owners can start a plan." }, { status: 403 });
  if (!advisorConfigured()) return Response.json({ error: "The AI advisor isn't configured, so we can't read this for you. Fill in the form instead." }, { status: 503 });

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_FILES * MAX_UPLOAD_BYTES + 256 * 1024) return Response.json({ error: "That's too much to read at once. Keep it to five files of up to 25 MB." }, { status: 413 });

  const recent = await withTenant(user.orgId, () =>
    prisma.auditLog.count({ where: { actorId: user.id, action: "quickstart.read", createdAt: { gte: new Date(Date.now() - 3600_000) } } }),
  );
  if (recent >= PER_HOUR) return Response.json({ error: "You've started a lot of plans in the last hour. Please wait a little, or fill in the form yourself." }, { status: 429 });

  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Couldn't read that. Please try again." }, { status: 400 });
  const str = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v.trim() : "";
  };
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0).slice(0, MAX_FILES);
  const text = str("text");
  if (!text && !str("name") && !files.length) return Response.json({ error: "Tell us a little about the business, or add a file." }, { status: 400 });

  const notes: string[] = [];
  try {
    const read = await readStarter(text, await Promise.all(files.map(async (f) => ({ name: f.name.slice(0, 120), bytes: Buffer.from(await f.arrayBuffer()) }))));
    notes.push(...read.fileErrors);
    // What the owner typed into the name and place fields wins over what we read.
    const basics: StarterBasics = { ...read.basics, name: str("name").slice(0, 120) || read.basics.name };
    const doLookup = str("lookup") === "1" && !!basics.name;
    const [lookup, naics] = await Promise.all([
      doLookup ? lookupBusiness(basics.name!, basics.city, basics.state).catch((): LookupResult => ({ ok: false, found: "unsure", whatItDoes: null, details: [], error: "The web search didn't work just now." })) : Promise.resolve(null),
      basics.what_it_does ? naicsSuggestions(basics.what_it_does).catch(() => []) : Promise.resolve([]),
    ]);
    if (str("lookup") === "1" && !basics.name) notes.push("We couldn't tell the business's name, so we didn't search the web. Add it below.");
    if (lookup && !lookup.ok && lookup.error) notes.push(lookup.error);
    // No industry from the owner? Use the web's description for the code suggestions.
    const naicsFinal = naics.length || !lookup?.whatItDoes ? naics : await naicsSuggestions(lookup.whatItDoes.value).catch(() => []);

    await withTenant(user.orgId, () =>
      audit(user, "quickstart.read", "Business", undefined, {
        files: files.length,
        typedChars: text.length,
        lookup: doLookup,
        query: lookup?.query ?? null,
        found: lookup?.found ?? null,
        webDetails: lookup?.details.length ?? 0,
      }),
    );
    return Response.json({ basics, details: read.details, lookup, naics: naicsFinal, notes } satisfies QuickStartResponse);
  } catch (e) {
    console.error("[quickstart]", e);
    return Response.json({ error: "We couldn't read that just now. Try again, or fill in the form yourself." }, { status: 500 });
  }
}
