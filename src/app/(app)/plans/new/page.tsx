import Link from "next/link";
import { requireRole } from "@/lib/dal";
import { PageHeader } from "@/components/ui";
import { advisorConfigured } from "@/lib/advisor/engine";
import { QuickStart } from "./quick-start";

export default async function NewPlanPage() {
  await requireRole("OWNER");
  const ready = advisorConfigured();
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/plans" className="mb-6 inline-block text-sm font-medium text-muted hover:text-ink">← My plans</Link>
      <PageHeader
        eyebrow="New plan"
        title={ready ? "Tell us about your business" : "Tell us the basics"}
        description={
          ready
            ? "Type, talk or drop in files: whatever's easiest. We'll pick out the details, look the business up online if you like, and you check everything before it goes into your plan."
            : "A few facts to set up your plan. The advisor uses them to pick the right SBDC rubric and to look up industry data."
        }
      />
      <QuickStart advisorReady={ready} />
    </div>
  );
}
