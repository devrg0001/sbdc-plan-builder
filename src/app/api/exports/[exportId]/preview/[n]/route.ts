import { withTenant } from "@/lib/db";
import { apiUser } from "@/lib/api-user";
import { verifyExportLink } from "@/lib/signed-url";
import { readExportPreview } from "@/lib/exports";

export const runtime = "nodejs";

/** A deck slide preview through a short-lived link bound to the viewer and the slide. */
export async function GET(req: Request, ctx: RouteContext<"/api/exports/[exportId]/preview/[n]">) {
  const { exportId, n } = await ctx.params;
  const user = await apiUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  if (!/^\d{1,3}$/.test(n) || !verifyExportLink(process.env.AUTH_SECRET!, `${exportId}.p${n}`, user.id, url.searchParams.get("exp"), url.searchParams.get("sig"))) {
    return new Response("This link has expired. Reload the page.", { status: 403 });
  }
  const png = await withTenant(user.orgId, () => readExportPreview(user, exportId, Number(n)));
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" },
  });
}
