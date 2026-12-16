import { createHmac } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * Magic-link rate limiting. Each sent link is recorded in the audit log (action
 * auth.link_sent) with the requester's IP and a keyed hash of the email, never the email itself.
 * Limits are counted from those rows, so they hold across server instances with no extra store.
 */
export const LINK_LIMITS = {
  perEmail: { max: 5, windowMin: 60 },
  perIp: { max: 20, windowMin: 60 },
} as const;

export function emailKey(email: string) {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "dev").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/** The client IP as reported by the proxy in front of the app (set TRUSTED_PROXY in production; see NOTES). */
export function clientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || headers.get("x-real-ip") || "unknown";
}

export async function magicLinkAllowed(email: string, ip: string, now = new Date()): Promise<{ ok: true } | { ok: false; retryMinutes: number }> {
  const key = emailKey(email);
  const since = (min: number) => new Date(now.getTime() - min * 60_000);
  const [byEmail, byIp] = await Promise.all([
    prisma.auditLog.findMany({ where: { action: "auth.link_sent", targetType: "email", targetId: key, createdAt: { gte: since(LINK_LIMITS.perEmail.windowMin) } }, select: { createdAt: true }, orderBy: { createdAt: "asc" } }),
    ip === "unknown" ? Promise.resolve([]) : prisma.auditLog.findMany({ where: { action: "auth.link_sent", ip, createdAt: { gte: since(LINK_LIMITS.perIp.windowMin) } }, select: { createdAt: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const wait = (rows: { createdAt: Date }[], max: number, windowMin: number) =>
    rows.length >= max ? Math.max(1, Math.ceil((rows[rows.length - max].createdAt.getTime() + windowMin * 60_000 - now.getTime()) / 60_000)) : 0;
  const retry = Math.max(wait(byEmail, LINK_LIMITS.perEmail.max, LINK_LIMITS.perEmail.windowMin), wait(byIp, LINK_LIMITS.perIp.max, LINK_LIMITS.perIp.windowMin));
  return retry ? { ok: false, retryMinutes: retry } : { ok: true };
}

export async function recordMagicLink(email: string, ip: string) {
  await prisma.auditLog.create({ data: { action: "auth.link_sent", targetType: "email", targetId: emailKey(email), ip: ip === "unknown" ? null : ip } });
}

export class RateLimited extends Error {}
