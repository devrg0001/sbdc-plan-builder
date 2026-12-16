import { prisma, withTenant } from "@/lib/db";
import { planScope } from "@/lib/scope";
import { apiUser } from "@/lib/api-user";
import { uploadDocument, UploadRejected } from "@/lib/documents";
import { MAX_UPLOAD_BYTES } from "@/lib/extraction/files";

export const runtime = "nodejs";

/** Multipart upload of one document (field "file", optional "docType"). Owners only. */
export async function POST(req: Request, ctx: RouteContext<"/api/plans/[planId]/documents">) {
  const { planId } = await ctx.params;
  const user = await apiUser();
  if (!user) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (user.role !== "OWNER") return Response.json({ error: "Only the business owner can upload documents." }, { status: 403 });
  const plan = await withTenant(user.orgId, () => prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, select: { id: true } }));
  if (!plan) return Response.json({ error: "Not found" }, { status: 404 });

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES + 64 * 1024) return Response.json({ error: "Files can be up to 25 MB." }, { status: 413 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a file to upload." }, { status: 400 });
  const docType = form?.get("docType");
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const id = await withTenant(user.orgId, () =>
      uploadDocument(user, planId, { name: file.name, bytes, declaredType: typeof docType === "string" && docType ? docType : null }),
    );
    return Response.json({ id });
  } catch (e) {
    if (e instanceof UploadRejected) return Response.json({ error: e.message }, { status: 422 });
    console.error("[upload]", e);
    return Response.json({ error: "The upload failed. Please try again." }, { status: 500 });
  }
}
