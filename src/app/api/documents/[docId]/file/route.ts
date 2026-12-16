import { prisma, withTenant } from "@/lib/db";
import { businessScope } from "@/lib/scope";
import { apiUser } from "@/lib/api-user";
import { verifyDocumentLink } from "@/lib/signed-url";
import { readDocumentFile } from "@/lib/documents";
import { isTextual } from "@/lib/extraction/files";

export const runtime = "nodejs";

/**
 * Serves a document through a short-lived signed link. Three checks: a signed-in user, a valid
 * unexpired signature bound to that user, and the user's tenant scope. Every read is audited.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/documents/[docId]/file">) {
  const { docId } = await ctx.params;
  const user = await apiUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  if (!verifyDocumentLink(process.env.AUTH_SECRET!, docId, user.id, url.searchParams.get("exp"), url.searchParams.get("sig"))) {
    return new Response("This link has expired. Reload the page to get a new one.", { status: 403 });
  }
  const result = await withTenant(user.orgId, async () => {
    const visible = await prisma.document.findFirst({ where: { id: docId, business: businessScope(user) }, select: { id: true } });
    return visible ? readDocumentFile(user, docId) : null;
  });
  if (!result) return new Response("Not found", { status: 404 });
  const { doc, bytes } = result;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": doc.mimeType,
      // Office files and CSVs are downloaded, never rendered by the browser.
      "Content-Disposition": `${isTextual(doc.mimeType) ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
