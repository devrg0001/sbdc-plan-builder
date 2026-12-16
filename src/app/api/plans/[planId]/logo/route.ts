import { withTenant } from "@/lib/db";
import { apiUser } from "@/lib/api-user";
import { LogoRejected, uploadLogo } from "@/lib/exports";

export const runtime = "nodejs";

/** Owner uploads the business logo (re-encoded to PNG, stored encrypted). */
export async function POST(req: Request, ctx: RouteContext<"/api/plans/[planId]/logo">) {
  const { planId } = await ctx.params;
  const user = await apiUser();
  if (!user) return Response.json({ error: "Sign in again." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose an image." }, { status: 400 });
  try {
    await withTenant(user.orgId, async () => uploadLogo(user, planId, Buffer.from(await file.arrayBuffer())));
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof LogoRejected) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
