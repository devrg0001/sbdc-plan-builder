import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Disclaimer } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    const role = session.user.role;
    redirect(role === "COUNSELOR" ? "/counselor" : role === "ADMIN" ? "/admin" : "/plans");
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-10">
      <header className="flex items-center justify-between">
        <Wordmark />
        <Link href="/signin" className="text-sm font-medium text-ink-soft hover:text-ink">Sign in</Link>
      </header>

      <section className="grid flex-1 items-center gap-12 py-16 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="mb-4 text-xs font-medium uppercase tracking-[0.16em] text-accent">Small Business Development Center</p>
          <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-ink md:text-5xl">
            A business plan your lender will take seriously.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-ink-soft">
            Work section by section with an AI advisor that asks for what only you know, looks up the market facts it can cite, and never fills a gap with a guess. Your SBDC counselor reviews it with you.
          </p>
          <div className="mt-8 flex gap-3">
            <Link href="/signin" className="inline-flex h-11 items-center rounded-lg bg-ink px-5 text-sm font-medium text-white hover:bg-[#0c182a]">
              Start or continue a plan
            </Link>
          </div>
        </div>
        <ul className="space-y-4">
          {[
            ["Follows the SBDC rubric", "Every checklist item is tracked: missing, drafted or confirmed."],
            ["Your numbers, not invented ones", "Figures come from your documents or assumptions you confirm."],
            ["Cited research", "Market, demographic and competitor facts carry their source and date."],
            ["Lender- or investor-ready", "Exports a plan, financial workbook, client profile or pitch deck."],
          ].map(([t, d]) => (
            <li key={t} className="rounded-xl border border-line bg-surface p-5">
              <p className="font-medium text-ink">{t}</p>
              <p className="mt-1 text-sm leading-6 text-muted">{d}</p>
            </li>
          ))}
        </ul>
      </section>
      <Disclaimer className="border-t border-line pt-6" />
    </main>
  );
}
