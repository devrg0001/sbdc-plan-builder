import Link from "next/link";
import { requireRole } from "@/lib/dal";
import { PageHeader } from "@/components/ui";
import { IntakeForm } from "./intake-form";

export default async function NewPlanPage() {
  await requireRole("OWNER");
  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/plans" className="text-sm text-muted hover:text-ink">← My plans</Link>
      <PageHeader eyebrow="New plan" title="Tell us the basics" />
      <IntakeForm />
    </div>
  );
}
