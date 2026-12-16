import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { getReview } from "@/lib/documents";
import { signDocumentLink } from "@/lib/signed-url";
import { DOC_TYPE_LABEL } from "@/lib/extraction/doc-types";
import { ReviewScreen } from "@/components/documents/review-screen";

export default async function DocumentReviewPage({ params }: PageProps<"/plans/[planId]/documents/[docId]">) {
  const { planId, docId } = await params;
  const user = await getSessionUser();
  const r = await withTenant(user.orgId, () => getReview(user, planId, docId));
  const fileUrl = signDocumentLink(process.env.AUTH_SECRET!, r.doc.id, user.id);

  return (
    <ReviewScreen
      planId={planId}
      docId={r.doc.id}
      filename={r.doc.filename}
      mimeType={r.doc.mimeType}
      pageCount={r.doc.pageCount}
      fileUrl={fileUrl}
      docTypeLabel={r.extraction ? DOC_TYPE_LABEL[r.extraction.docType] : null}
      reviewed={r.extraction?.status !== "PENDING"}
      summary={r.extraction?.summary ?? ""}
      notes={r.extraction?.notes ?? []}
      checks={r.checks}
      rows={r.rows}
      person={r.person}
      usdFacts={r.usdFacts}
      readOnly={user.role !== "OWNER"}
    />
  );
}
