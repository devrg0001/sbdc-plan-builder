import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { Card, PageHeader } from "@/components/ui";

// Dev-only: shows magic-link emails that would have been sent. 404 in production or when SMTP is configured.
export default async function DevMailbox() {
  if (process.env.NODE_ENV === "production" || process.env.EMAIL_SERVER) notFound();
  const mails = await prisma.devMail.findMany({ orderBy: { createdAt: "desc" }, take: 20 });
  return (
    <main className="mx-auto w-full max-w-3xl px-6 py-12">
      <PageHeader eyebrow="Development only" title="Dev mailbox" />
      {mails.length === 0 && <p className="text-muted">No emails yet. Request a sign-in link first.</p>}
      <div className="space-y-3">
        {mails.map((m) => (
          <Card key={m.id} className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{m.to}</p>
              <p className="text-xs text-muted">{m.subject} · {m.createdAt.toLocaleTimeString()}</p>
            </div>
            <a href={m.url} className="shrink-0 rounded-lg bg-ink px-3 py-2 text-sm font-medium text-white">Sign in</a>
          </Card>
        ))}
      </div>
    </main>
  );
}
