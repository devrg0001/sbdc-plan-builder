import { z } from "zod";
import { auth } from "@/auth";
import { prisma, withTenant } from "@/lib/db";
import { planScope } from "@/lib/scope";
import { runTurn, type AdvisorEvent } from "@/lib/advisor/engine";

export const runtime = "nodejs";
export const maxDuration = 300;

const Body = z.object({ message: z.string().trim().min(1).max(8000).nullable() });

/** Streams one advisor turn as Server-Sent Events. Only the plan's owners can talk to the advisor. */
export async function POST(req: Request, ctx: RouteContext<"/api/plans/[planId]/chat">) {
  const { planId } = await ctx.params;
  const session = await auth();
  if (!session?.user?.id || !session.user.orgId) return new Response("Unauthorized", { status: 401 });
  const user = { id: session.user.id, role: session.user.role, orgId: session.user.orgId };
  if (user.role !== "OWNER") return new Response("Only the business owner can talk to the advisor.", { status: 403 });

  const plan = await withTenant(user.orgId, () => prisma.plan.findFirst({ where: { id: planId, ...planScope(user) }, select: { id: true } }));
  if (!plan) return new Response("Not found", { status: 404 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Bad request", { status: 400 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (e: AdvisorEvent) => {
        if (!open) return; // client went away; the turn still completes so plan state stays consistent
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          open = false;
        }
      };
      await withTenant(user.orgId, () => runTurn({ planId, ownerText: parsed.data.message, emit }));
      if (open) controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}
