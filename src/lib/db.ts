import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Two connections:
 *
 * - `prisma` (DATABASE_URL) connects as a restricted role that Postgres row-level security
 *   applies to. Inside `withTenant(orgId, fn)` every query runs in a transaction that first sets
 *   `app.org_id`, and the RLS policies only show that organization's rows. Outside a tenant
 *   context, tenant tables return nothing: the database fails closed even if a query forgets
 *   its scope. This backs up the DAL's per-role scoping, which stays the primary check.
 * - `adminPrisma` (DATABASE_ADMIN_URL) bypasses RLS. Only the worker's queue claim, migrations
 *   and seeds use it.
 */

// One process-wide store. Next.js can load this module more than once (pages and route handlers
// are bundled separately) while the client below is cached on globalThis; if each copy had its
// own store, the shared client would read the wrong one and RLS would hide everything.
const gs = globalThis as unknown as { tenantStore?: AsyncLocalStorage<{ orgId: string }> };
const tenant = (gs.tenantStore ??= new AsyncLocalStorage<{ orgId: string }>());

/** Runs `fn` with the organization as the row-level-security context for every query in it. */
export async function withTenant<T>(orgId: string, fn: () => PromiseLike<T>): Promise<T> {
  if (!orgId) throw new Error("withTenant needs an organization id");
  // Awaited *inside* the context: Prisma queries are lazy and only run when awaited, so
  // `withTenant(org, () => prisma.plan.findFirst(...))` would otherwise execute after the
  // context has closed, without a tenant (and RLS would correctly return nothing).
  return tenant.run({ orgId }, async () => await fn());
}

/**
 * Scripts only (smoke tests, simulations): sets the tenant for the rest of a linear,
 * top-level script. Request code must use withTenant, which scopes it to one call.
 */
export function enterTenantForScript(orgId: string) {
  if (!orgId) throw new Error("enterTenantForScript needs an organization id");
  tenant.enterWith({ orgId });
}

export function currentTenant(): string | null {
  return tenant.getStore()?.orgId ?? null;
}

function base(url: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

const rls = Prisma.defineExtension((client) =>
  client.$extends({
    name: "tenant-rls",
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const orgId = tenant.getStore()?.orgId;
          if (!orgId) return query(args);
          const [, result] = await client.$transaction([client.$executeRaw`SELECT set_config('app.org_id', ${orgId}, TRUE)`, query(args)]);
          return result;
        },
      },
    },
  }),
);

function createApp() {
  return base(process.env.DATABASE_URL!).$extends(rls);
}

const g = globalThis as unknown as { prisma?: ReturnType<typeof createApp>; adminPrisma?: PrismaClient };

/** App client (RLS-restricted). Pages and actions still go through the DAL for per-role scoping. */
export const prisma = g.prisma ?? createApp();
/** RLS-bypassing client: worker queue claims only. */
export const adminPrisma = g.adminPrisma ?? base(process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL!);

if (process.env.NODE_ENV !== "production") {
  g.prisma = prisma;
  g.adminPrisma = adminPrisma;
}

export type AppDb = typeof prisma;

/**
 * The RLS-extended client typed as a plain PrismaClient, for shared helpers that the seed also
 * calls (src/rubric/instantiate.ts). The runtime object, and so the tenant context, is unchanged.
 */
export function helperDb(): PrismaClient {
  return prisma as unknown as PrismaClient;
}
