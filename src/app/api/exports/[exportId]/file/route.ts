import { withTenant } from "@/lib/db";
import { apiUser } from "@/lib/api-user";
import { verifyExportLink } from "@/lib/signed-url";
import { readExportFile } from "@/lib/exports";

export const runtime = "nodejs";

/** Serves an export through a short-lived link bound to the viewer; scope re-checked; audited. */
export async function GET(req: Request, ctx: RouteContext<"/api/exports/[exportId]/file">) {
  const { exportId } = await ctx.params;
  const user = await apiUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  if (!verifyExportLink(process.env.AUTH_SECRET!, exportId, user.id, url.searchParams.get("exp"), url.searchParams.get("sig"))) {
    return new Response("This link has expired. Reload the page to get a new one.", { status: 403 });
  }
  const { bytes, mime, filename } = await withTenant(user.orgId, () => readExportFile(user, exportId));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}
