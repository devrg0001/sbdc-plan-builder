import { getSessionUser } from "@/lib/dal";
import { withTenant } from "@/lib/db";
import { getReview, readDocumentFile } from "@/lib/documents";
import { isTextual } from "@/lib/extraction/files";
import { documentText } from "@/lib/extraction/convert";
import { signDocumentLink } from "@/lib/signed-url";
import { DOC_TYPE_LABEL } from "@/lib/extraction/doc-types";
import { ReviewScreen } from "@/components/documents/review-screen";

export default async function DocumentReviewPage({ params }: PageProps<"/plans/[planId]/documents/[docId]">) {
  const { planId, docId } = await params;
  const user = await getSessionUser();
  const r = await withTenant(user.orgId, () => getReview(user, planId, docId));
  const fileUrl = signDocumentLink(process.env.AUTH_SECRET!, r.doc.id, user.id);
  // Word, Excel and CSV can't be shown in the browser, so the left pane shows the text that was read.
  const textPreview = isTextual(r.doc.mimeType)
    ? await withTenant(user.orgId, async () => {
        const { bytes } = await readDocumentFile(user, r.doc.id);
        return documentText(bytes, r.doc.mimeType).catch(() => "This file's text couldn't be shown.");
      })
    : null;

  return (
    <ReviewScreen
      planId={planId}
      docId={r.doc.id}
      filename={r.doc.filename}
      mimeType={r.doc.mimeType}
      pageCount={r.doc.pageCount}
      fileUrl={fileUrl}
      textPreview={textPreview}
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
