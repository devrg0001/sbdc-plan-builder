import type { Prisma } from "@/generated/prisma/client";
import type { Role } from "@/generated/prisma/enums";

export type SessionUser = { id: string; role: Role; orgId: string; name?: string | null; email?: string | null };

/**
 * Tenant scoping rules (pure, unit-tested). Always intersected with the user's organization:
 *   OWNER → businesses they are a member of; COUNSELOR → assigned businesses; ADMIN → whole org.
 */
export function businessScope(user: SessionUser): Prisma.BusinessWhereInput {
  const base: Prisma.BusinessWhereInput = { orgId: user.orgId };
  switch (user.role) {
    case "ADMIN":
      return base;
    case "COUNSELOR":
      return { ...base, counselors: { some: { counselorId: user.id } } };
    case "OWNER":
      return { ...base, members: { some: { userId: user.id } } };
  }
}

export function planScope(user: SessionUser): Prisma.PlanWhereInput {
  return { business: businessScope(user) };
}

