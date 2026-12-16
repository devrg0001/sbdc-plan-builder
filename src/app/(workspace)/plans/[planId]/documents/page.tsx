import Link from "next/link";
import { getPlan, getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { listDocuments } from "@/lib/documents";
import { DOC_TYPE_LABEL, isDocType } from "@/lib/extraction/doc-types";
import { Badge, Card, Disclaimer, PageHeader } from "@/components/ui";
import { UploadForm } from "@/components/documents/upload-form";
import { AutoRefresh } from "@/components/documents/auto-refresh";
import { DocumentActions } from "@/components/documents/document-actions";

const STATUS: Record<string, { label: string; tone: "neutral" | "accent" | "ok" | "warn" }> = {
  UPLOADED: { label: "Queued", tone: "neutral" },
  PROCESSING: { label: "Reading…", tone: "neutral" },
  NEEDS_REVIEW: { label: "Ready to review", tone: "accent" },
  REVIEWED: { label: "Reviewed", tone: "ok" },
  FAILED: { label: "Couldn't read", tone: "warn" },
};

function size(n: number) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export default async function DocumentsPage({ params, searchParams }: PageProps<"/plans/[planId]/documents">) {
  const { planId } = await params;
  const { reviewed } = await searchParams;
  const user = await getSessionUser();
  const { plan, docs } = await withTenant(user.orgId, async () => ({ plan: await getPlan(user, planId), docs: await listDocuments(user, planId) }));
  const owner = user.role === "OWNER";
  const busy = docs.some((d) => d.status === "PROCESSING" || d.status === "UPLOADED");

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <Link href={`/plans/${planId}`} className="text-sm text-muted hover:text-ink">← Back to the plan</Link>
        <div className="mt-3">
          <PageHeader eyebrow={plan.business.name} title="Documents" />
        </div>
        <p className="-mt-5 mb-6 max-w-2xl text-sm leading-6 text-ink-soft">
          Upload a lease, contractor or equipment quotes, a P&amp;L or Schedule C, a balance sheet, bank statements or résumés. We read the figures, check that the totals add up, and show you each one next to the page it came from. Nothing goes into your plan until you confirm it.
        </p>

        {reviewed && <p className="mb-4 rounded-lg bg-ok-soft px-4 py-2.5 text-sm text-ok">Review saved. The confirmed figures are now in your plan.</p>}
        {owner && <UploadForm planId={planId} />}
        {busy && <AutoRefresh everyMs={3000} />}

        <Card className="mt-6 overflow-hidden">
          {docs.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted">No documents yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-paper/50 text-left text-xs text-muted">
                <tr>
                  <th className="px-5 py-2.5 font-medium">File</th>
                  <th className="px-3 py-2.5 font-medium">Type</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {docs.map((d) => {
                  const s = STATUS[d.status];
                  return (
                    <tr key={d.id} className="align-top">
                      <td className="px-5 py-3">
                        <p className="max-w-[260px] truncate font-medium" title={d.filename}>{d.filename}</p>
                        <p className="text-xs text-muted">
                          {d.pageCount ? `${d.pageCount} page${d.pageCount > 1 ? "s" : ""} · ` : ""}
                          {size(d.sizeBytes)} · {d.createdAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-ink-soft">{isDocType(d.docType) ? DOC_TYPE_LABEL[d.docType] : "—"}</td>
                      <td className="px-3 py-3">
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {d.status === "FAILED" && d.error && <p className="mt-1 max-w-[240px] text-xs text-warn">{d.error}</p>}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <DocumentActions planId={planId} docId={d.id} status={d.status} owner={owner} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
        <p className="mt-4 text-xs leading-5 text-muted">
          Files are encrypted at rest and only you and your assigned SBDC counselor can open them. Every view is logged. Don&apos;t upload documents showing full Social Security numbers if you can avoid it; any we find are masked.
        </p>
        <Disclaimer className="mt-2" />
      </div>
    </div>
  );
}
