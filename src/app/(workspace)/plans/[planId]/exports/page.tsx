import Link from "next/link";
import sharp from "sharp";
import { getPlan, getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { exportPreview, listExports, readLogo } from "@/lib/exports";
import { EXPORT_GROUPS, EXPORT_KINDS } from "@/lib/export/kinds";
import { Badge, Card, Disclaimer, PageHeader } from "@/components/ui";
import { AutoRefresh } from "@/components/documents/auto-refresh";
import { ExportButton, LogoForm } from "@/components/exports/controls";

const STATUS: Record<string, { label: string; tone: "neutral" | "accent" | "ok" | "warn" }> = {
  QUEUED: { label: "Queued", tone: "neutral" },
  RUNNING: { label: "Building…", tone: "neutral" },
  DONE: { label: "Ready", tone: "ok" },
  FAILED: { label: "Failed", tone: "warn" },
};

function when(iso: string) {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export default async function ExportsPage({ params }: PageProps<"/plans/[planId]/exports">) {
  const { planId } = await params;
  const user = await getSessionUser();
  const { plan, preview, rows, logo } = await withTenant(user.orgId, async () => {
    const plan = await getPlan(user, planId);
    const preview = await exportPreview(user, planId);
    const rows = await listExports(user, planId);
    let logo: string | null = null;
    if (plan.business.logoKey) {
      const png = await sharp(await readLogo(user, plan.businessId)).resize(240, 120, { fit: "inside" }).png().toBuffer();
      logo = `data:image/png;base64,${png.toString("base64")}`;
    }
    return { plan, preview, rows, logo };
  });
  const owner = user.role === "OWNER";
  const busy = rows.some((r) => r.status === "QUEUED" || r.status === "RUNNING");
  const groups = Object.entries(EXPORT_GROUPS).filter(([, g]) => g.tracks.includes(plan.track));
  const warningsFor = (group: string) => preview?.groups[group] ?? null;
  const formats = (kinds: readonly (keyof typeof EXPORT_KINDS)[]) => kinds.map((k) => EXPORT_KINDS[k].format).join(" and ");
  const latestDeck = rows.find((r) => r.kind === "deck_pptx" && r.status === "DONE" && r.previews.length > 0);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {busy && <AutoRefresh everyMs={2000} />}
      <div className="mx-auto max-w-4xl px-6 py-8">
        <Link href={`/plans/${planId}`} className="text-sm text-muted hover:text-ink">← Back to the plan</Link>
        <div className="mt-3">
          <PageHeader eyebrow={plan.business.name} title="Export" />
        </div>
        <p className="-mt-5 mb-6 max-w-2xl text-sm leading-6 text-ink-soft">
          Anything not yet confirmed prints as a highlighted <span className="rounded bg-warn-soft px-1 font-medium text-warn">[CONFIRM: …]</span> placeholder, so nothing unverified reaches {plan.track === "INVESTOR" ? "an investor" : "a lender"}. Every file carries a notice that it is a planning aid.
        </p>

        {owner && (
          <Card className="mb-6 p-5">
            <h2 className="text-sm font-semibold">Logo</h2>
            <p className="mb-3 mt-1 text-sm text-ink-soft">Optional. It goes on the cover{plan.track === "INVESTOR" ? " and the deck's title slide" : ""}, and its main color is used for headings, table headers{plan.track === "INVESTOR" ? " and the deck's accents" : ""}.</p>
            <LogoForm planId={planId} preview={logo} />
            {preview?.accent && (
              <p className="mt-3 flex items-center gap-2 text-xs text-muted">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: `#${preview.accent}` }} /> Accent color from your logo
              </p>
            )}
          </Card>
        )}

        <div className="space-y-4">
          {groups.map(([key, g]) => {
            const w = warningsFor(key);
            const count = w?.placeholders.length ?? 0;
            const bySection = new Map<string, number>();
            for (const p of w?.placeholders ?? []) bySection.set(p.section, (bySection.get(p.section) ?? 0) + 1);
            return (
              <Card key={key} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="max-w-xl">
                    <h2 className="font-semibold">{g.label}</h2>
                    <p className="mt-1 text-sm text-ink-soft">{g.description}</p>
                    <p className="mt-1 text-xs text-muted">{formats(g.kinds)}</p>
                  </div>
                  <ExportButton planId={planId} group={key} label={`Export ${g.label.toLowerCase()}`} placeholders={count} />
                </div>
                {w && (count > 0 || w.notes.length > 0) && (
                  <details className="mt-4 rounded-lg bg-warn-soft/50 px-4 py-3 text-sm">
                    <summary className="cursor-pointer font-medium text-warn">
                      {count > 0 ? `${count} placeholder${count === 1 ? "" : "s"} left` : "Not finished yet"}
                      {w.notes.length > 0 && ` · ${w.notes.length} note${w.notes.length === 1 ? "" : "s"}`}
                    </summary>
                    <ul className="mt-2 space-y-1 text-ink-soft">
                      {w.notes.map((n) => <li key={n}>• {n}</li>)}
                      {[...bySection].map(([s, n]) => <li key={s}>• {s}: {n} to confirm</li>)}
                    </ul>
                  </details>
                )}
              </Card>
            );
          })}
        </div>

        {latestDeck && (
          <>
            <h2 className="mb-1 mt-10 text-sm font-semibold">Pitch deck preview</h2>
            <p className="mb-3 text-xs text-muted">The latest deck, {when(latestDeck.createdAt)}: {latestDeck.previews.length} slides. Open the PowerPoint for speaker notes and editable charts.</p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {latestDeck.previews.map((src, i) => (
                <a key={src} href={src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-line bg-white shadow-sm hover:shadow">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Slide ${i + 1}`} className="aspect-video w-full object-cover" loading="lazy" />
                </a>
              ))}
            </div>
          </>
        )}

        <h2 className="mb-3 mt-10 text-sm font-semibold">Files</h2>
        <Card className="overflow-hidden">
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted">No exports yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-paper/50 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">File</th>
                  <th className="px-3 py-2.5 font-medium">Requested</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-5 py-3">
                      <div className="font-medium">{r.label}</div>
                      {r.warnings && (r.warnings.placeholders.length > 0 || r.warnings.notes.length > 0) && (
                        <div className="mt-0.5 text-xs text-warn">
                          {[r.warnings.placeholders.length ? `${r.warnings.placeholders.length} placeholders` : null, ...r.warnings.notes.slice(0, 2)].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted">{when(r.createdAt)}</td>
                    <td className="px-3 py-3"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></td>
                    <td className="px-5 py-3 text-right">
                      {r.url && <a href={r.url} className="font-medium text-ink underline underline-offset-4">Download</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <p className="mt-2 text-xs text-muted">Download links expire after 5 minutes; reload the page for a fresh one. Every download is recorded.</p>
        <Disclaimer className="mt-8" />
      </div>
    </div>
  );
}
