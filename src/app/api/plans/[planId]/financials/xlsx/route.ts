import { withTenant } from "@/lib/db";
import { apiUser } from "@/lib/api-user";
import { financialsWorkbook } from "@/lib/financials";

export const runtime = "nodejs";

/** The financial model as a live-formula Excel workbook. Owner or assigned counselor; audited. */
export async function GET(_req: Request, ctx: RouteContext<"/api/plans/[planId]/financials/xlsx">) {
  const { planId } = await ctx.params;
  const user = await apiUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { buf, filename } = await withTenant(user.orgId, () => financialsWorkbook(user, planId));
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
