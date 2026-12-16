import "server-only";
import { auth } from "@/auth";
import type { SessionUser } from "@/lib/scope";

/** Session user for route handlers (which answer with status codes instead of redirects). */
export async function apiUser(): Promise<SessionUser | null> {
  const session = await auth();
  if (!session?.user?.id || !session.user.orgId) return null;
  return { id: session.user.id, role: session.user.role, orgId: session.user.orgId, name: session.user.name, email: session.user.email };
}
