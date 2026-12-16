import "dotenv/config";
import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { RUBRICS, upsertRubricTemplate, createPlanFromTemplate } from "@/rubric/instantiate";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_ADMIN_URL ?? process.env.DATABASE_URL! }) });

async function main() {
  // 1. Rubrics (both tracks)
  for (const def of Object.values(RUBRICS)) {
    const t = await upsertRubricTemplate(prisma, def);
    const n = await prisma.rubricItem.count({ where: { section: { templateId: t.id } } });
    console.log(`rubric ${def.key} v${def.version}: ${def.sections.length} sections, ${n} items`);
  }

  // 2. Demo tenant + one user per role (dev only; sign in via magic link at /dev/mailbox)
  const org = await prisma.organization.upsert({
    where: { slug: "demo-sbdc" },
    update: {},
    create: { slug: "demo-sbdc", name: "Demo SBDC", retentionDays: 730 },
  });
  const mk = (email: string, name: string, role: "OWNER" | "COUNSELOR" | "ADMIN") =>
    prisma.user.upsert({ where: { email }, update: { role, orgId: org.id }, create: { email, name, role, orgId: org.id } });
  await mk("admin@demo-sbdc.test", "Avery Admin", "ADMIN");
  const counselor = await mk("counselor@demo-sbdc.test", "Casey Counselor", "COUNSELOR");
  const owner = await mk("owner@demo-sbdc.test", "Morgan Owner", "OWNER");

  // 3. Fictional demo business for stage 3 (lending track), assigned to the counselor
  let biz = await prisma.business.findFirst({ where: { orgId: org.id, name: "Harbor Light Coffee Roasters" } });
  if (!biz) {
    biz = await prisma.business.create({
      data: {
        orgId: org.id,
        name: "Harbor Light Coffee Roasters",
        stage: "STARTUP",
        industry: "Coffee shop and small-batch roastery",
        naicsCode: "722515",
        naicsTitle: "Snack and Nonalcoholic Beverage Bars",
        city: "Bethlehem",
        state: "PA",
        legalForm: "LLC",
        members: { create: { userId: owner.id } },
        counselors: { create: { orgId: org.id, counselorId: counselor.id } },
      },
    });
    await createPlanFromTemplate(prisma, biz.id, "LENDING");
    console.log("demo business + lending plan created");
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
