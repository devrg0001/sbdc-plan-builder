// Verifies Postgres row-level security against the live dev database:
//   - the app role can't bypass RLS
//   - every tenant table has RLS enabled and forced
//   - with no tenant context, tenant tables return nothing (fail closed)
//   - one organization can't read, update or insert into another's rows
// Run:  NODE_OPTIONS=--conditions=react-server npx tsx scripts/rls-check.mts
import "dotenv/config";
import { prisma, adminPrisma, withTenant } from "@/lib/db";

let failed = 0;
const ok = (cond: unknown, msg: string) => {
  if (cond) console.log("ok  ", msg);
  else {
    failed++;
    console.error("FAIL", msg);
  }
};

// 1. Role and catalog
const [role] = await prisma.$queryRawUnsafe<{ rolsuper: boolean; rolbypassrls: boolean; current_user: string }[]>(
  `SELECT r.rolsuper, r.rolbypassrls, current_user FROM pg_roles r WHERE r.rolname = current_user`,
);
ok(role.current_user === "sbdc_app", `app connects as sbdc_app (got ${role.current_user})`);
ok(!role.rolsuper && !role.rolbypassrls, "app role is not superuser and can't bypass RLS");

const EXEMPT = new Set(["User", "AuditLog", "Organization", "Account", "Session", "VerificationToken", "DevMail"]);
const tables = await adminPrisma.$queryRawUnsafe<{ table: string; rls: boolean; force: boolean }[]>(
  `SELECT c.relname AS table, c.relrowsecurity AS rls, c.relforcerowsecurity AS force
   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
     AND EXISTS (SELECT 1 FROM information_schema.columns col
                 WHERE col.table_schema = 'public' AND col.table_name = c.relname
                   AND col.column_name IN ('planId', 'businessId', 'documentId', 'orgId'))`,
);
for (const t of tables.filter((t) => !EXEMPT.has(t.table))) ok(t.rls && t.force, `RLS enabled and forced on "${t.table}"`);

// 2. Fixtures: a second organization with its own business and plan (created as admin)
const orgA = await adminPrisma.organization.findUniqueOrThrow({ where: { slug: "demo-sbdc" } });
const orgB = await adminPrisma.organization.upsert({ where: { slug: "rls-check-org" }, create: { slug: "rls-check-org", name: "RLS check" }, update: {} });
const tmpl = await adminPrisma.rubricTemplate.findFirstOrThrow({ where: { track: "LENDING" } });
const bizB = await adminPrisma.business.create({
  data: { orgId: orgB.id, name: "Other Center Bakery", stage: "STARTUP", industry: "Bakery", city: "Reading", state: "PA", legalForm: "LLC" },
});
const planB = await adminPrisma.plan.create({ data: { businessId: bizB.id, track: "LENDING", templateId: tmpl.id } });
await adminPrisma.fact.create({ data: { planId: planB.id, key: "business.secret", label: "secret", value: "B only", status: "CONFIRMED" } });

try {
  // 3. No tenant context: nothing visible
  ok((await prisma.business.count()) === 0, "no tenant context → 0 businesses visible");
  ok((await prisma.fact.count()) === 0, "no tenant context → 0 facts visible");

  // 4. Org A can't see, change or add to org B's data
  await withTenant(orgA.id, async () => {
    const names = (await prisma.business.findMany({ select: { name: true } })).map((b) => b.name);
    ok(names.length > 0 && !names.includes("Other Center Bakery"), `org A sees its own businesses only (${names.length})`);
    ok((await prisma.plan.findUnique({ where: { id: planB.id } })) === null, "org A can't read org B's plan by id");
    ok((await prisma.fact.findMany({ where: { planId: planB.id } })).length === 0, "org A can't read org B's facts");
    const upd = await prisma.fact.updateMany({ where: { planId: planB.id }, data: { value: "tampered" } });
    ok(upd.count === 0, "org A can't update org B's facts");
    let inserted = true;
    try {
      await prisma.fact.create({ data: { planId: planB.id, key: "business.injected", label: "x", value: "x", status: "CONFIRMED" } });
    } catch {
      inserted = false;
    }
    ok(!inserted, "org A can't insert facts into org B's plan");
    let moved = true;
    try {
      await prisma.business.create({ data: { orgId: orgB.id, name: "Smuggled", stage: "IDEA", industry: "x", city: "x", state: "PA", legalForm: "LLC" } });
    } catch {
      moved = false;
    }
    ok(!moved, "org A can't create a business in org B");
  });

  // 4b. A query returned (not awaited) from the callback still runs inside the tenant context.
  // Prisma queries are lazy; this caught a real bug where they ran after the context closed.
  const lazy = await withTenant(orgA.id, () => prisma.business.findMany({ select: { id: true } }));
  ok(lazy.length > 0, "a lazily returned query runs under the tenant context");

  // 5. Org B sees exactly its own
  await withTenant(orgB.id, async () => {
    const bizs = await prisma.business.findMany({ select: { id: true } });
    ok(bizs.length === 1 && bizs[0].id === bizB.id, "org B sees only its own business");
    const fact = await prisma.fact.findFirst({ where: { planId: planB.id, key: "business.secret" } });
    ok(fact?.value === "B only", "org B reads its own fact, untouched");
  });
} finally {
  await adminPrisma.business.delete({ where: { id: bizB.id } });
  await adminPrisma.organization.delete({ where: { id: orgB.id } });
}

console.log(failed ? `\n${failed} check(s) failed` : "\nAll RLS checks passed");
process.exit(failed ? 1 : 0);
