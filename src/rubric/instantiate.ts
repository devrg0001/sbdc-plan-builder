// Pure DB helpers shared by the seed script and server code. No "server-only" import so tsx can run it.
import type { PrismaClient } from "@/generated/prisma/client";
import type { Track } from "@/generated/prisma/enums";
import type { RubricTemplateDef } from "./types";

/**
 * The seed passes a plain client; the app passes its RLS-extended client through `helperDb()`
 * (src/lib/db.ts). Both have the same model methods at runtime.
 */
type Db = Pick<PrismaClient, "plan" | "rubricItem" | "rubricSection" | "rubricTemplate">;
import { lendingRubric } from "./lending";
import { investorRubric } from "./investor";

export const RUBRICS: Record<Track, RubricTemplateDef> = {
  LENDING: lendingRubric,
  INVESTOR: investorRubric,
};

/** Idempotently writes a rubric template (sections + items) for its key/version. */
export async function upsertRubricTemplate(prisma: Db, def: RubricTemplateDef) {
  const template = await prisma.rubricTemplate.upsert({
    where: { key_version: { key: def.key, version: def.version } },
    update: { name: def.name, sourceFile: def.sourceFile, track: def.track },
    create: { key: def.key, version: def.version, track: def.track, name: def.name, sourceFile: def.sourceFile },
  });

  for (const [si, s] of def.sections.entries()) {
    const section = await prisma.rubricSection.upsert({
      where: { templateId_key: { templateId: template.id, key: s.key } },
      update: { title: s.title, exportHeading: s.exportHeading ?? s.title, order: si, output: s.output ?? "plan", description: s.description, styleRef: s.styleRef },
      create: { templateId: template.id, key: s.key, title: s.title, exportHeading: s.exportHeading ?? s.title, order: si, output: s.output ?? "plan", description: s.description, styleRef: s.styleRef },
    });
    for (const [ii, it] of s.items.entries()) {
      const data = {
        text: it.text,
        guidance: it.guidance,
        example: it.example,
        satisfiedBy: it.satisfiedBy,
        requiredFacts: it.requiredFacts ?? [],
        origin: it.origin ?? "RUBRIC",
        optional: it.optional ?? false,
        appliesWhen: it.appliesWhen,
        order: ii,
      } as const;
      await prisma.rubricItem.upsert({
        where: { sectionId_key: { sectionId: section.id, key: it.key } },
        update: data,
        create: { sectionId: section.id, key: it.key, ...data },
      });
    }
  }
  return template;
}

/** Latest seeded template for a track. */
export async function latestTemplate(prisma: Db, track: Track) {
  const def = RUBRICS[track];
  return prisma.rubricTemplate.findFirstOrThrow({ where: { key: def.key }, orderBy: { version: "desc" } });
}

/** Creates a plan with a PlanSection per rubric section and a MISSING PlanItem per rubric item. */
export async function createPlanFromTemplate(prisma: Db, businessId: string, track: Track) {
  const template = await latestTemplate(prisma, track);
  const sections = await prisma.rubricSection.findMany({
    where: { templateId: template.id },
    include: { items: true },
    orderBy: { order: "asc" },
  });
  return prisma.plan.create({
    data: {
      businessId,
      track,
      templateId: template.id,
      currentSectionKey: sections.find((s) => s.output !== "review")?.key,
      sections: { create: sections.map((s) => ({ sectionId: s.id })) },
      items: { create: sections.flatMap((s) => s.items.map((i) => ({ itemId: i.id }))) },
    },
  });
}
