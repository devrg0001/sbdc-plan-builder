import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { Disclaimer } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";

const STEPS = [
  ["Tell it about the business", "Name, stage, what you do. The advisor picks the SBDC rubric for a bank loan plan or an investor profile and pitch."],
  ["Answer, upload, confirm", "It works one section at a time, asks only for what it can't look up, reads your quotes, P&Ls and leases, and drafts. Nothing goes in until you confirm it."],
  ["Review and export", "Your counselor scores each rubric item and comments. Export the plan, loan summary, financial workbook or pitch deck."],
];

const FEATURES: [string, string, string][] = [
  ["M4 5h12M4 10h12M4 15h7", "Follows the SBDC rubric", "Every checklist item is tracked as missing, drafted or confirmed, section by section."],
  ["M10 3v14M5 8l5-5 5 5", "Your numbers, not invented ones", "Figures come from your documents or assumptions you confirm. Gaps print as [CONFIRM] placeholders."],
  ["M4 16V9M10 16V4M16 16v-5", "Deterministic financials", "Three-year statements, cash flow, break-even and DSCR are calculated in code, never by the model."],
  ["M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0M10 6v4l3 2", "Cited research", "Industry size standards, county employment and competitor facts carry their source and date."],
  ["M6 3h6l4 4v10H6zM12 3v4h4", "Reads your documents", "PDFs, photos, Word, Excel and QuickBooks exports. Every figure is shown beside the page it came from."],
  ["M10 3l6 3v4c0 4-3 6.5-6 7-3-.5-6-3-6-7V6z", "Private by design", "Encrypted, isolated per client, identifiers masked, an audit log of every access and owner-controlled deletion."],
];

function ProductPreview() {
  const items: [string, "ok" | "draft" | "todo"][] = [
    ["Executive Summary", "ok"], ["Business Description", "ok"], ["Market Analysis", "draft"], ["Competitor Analysis", "draft"], ["Marketing", "todo"], ["Financial Section", "draft"],
  ];
  const dot = { ok: "bg-ok", draft: "bg-accent", todo: "border border-missing" };
  return (
    <div className="relative">
      <div aria-hidden className="absolute -inset-6 -z-10 rounded-[32px] bg-gradient-to-br from-accent/15 via-transparent to-ink/10 blur-2xl" />
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-lift)]">
        <div className="flex items-center gap-1.5 border-b border-line bg-paper px-4 py-2.5">
          {[0, 1, 2].map((i) => <span key={i} className="h-2.5 w-2.5 rounded-full bg-line" />)}
          <span className="ml-3 text-[11px] text-muted">Harbor Light Coffee Roasters · Bank / SBA loan plan</span>
        </div>
        <div className="grid grid-cols-[170px_1fr]">
          <div className="border-r border-line p-3">
            <p className="px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Sections</p>
            <ul className="mt-2 space-y-0.5">
              {items.map(([t, s], i) => (
                <li key={t} className={`flex items-center justify-between rounded-md px-2 py-1.5 text-[12px] ${i === 5 ? "bg-paper font-medium text-ink" : "text-ink-soft"}`}>
                  {t}<span className={`h-2 w-2 rounded-full ${dot[s]}`} />
                </li>
              ))}
            </ul>
            <div className="mt-4 px-1">
              <div className="flex justify-between text-[10px] text-muted"><span>57% complete</span><span>25/44</span></div>
              <div className="mt-1 h-1 rounded-full bg-paper-deep"><div className="h-1 w-[57%] rounded-full bg-ink" /></div>
            </div>
          </div>
          <div className="p-5">
            <p className="font-display text-lg text-ink">Financial Section</p>
            <p className="mt-2 text-[12.5px] leading-6 text-ink-soft">
              We are requesting a <Mark>SBA 7(a)</Mark> loan of <Mark>$185,000</Mark>, combined with <Mark>$45,000</Mark> of our own cash, at <Mark>10.5%</Mark> over <Mark>120 months</Mark>. Other sources: <Placeholder>[CONFIRM: other funding sources]</Placeholder>.
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[["Total project", "$230,000"], ["DSCR, year 1", "2.01×"], ["Lowest cash", "$44,710"]].map(([l, v]) => (
                <div key={l} className="rounded-lg border border-line-soft bg-paper px-2.5 py-2">
                  <p className="text-[10px] text-muted">{l}</p>
                  <p className="tabular text-[14px] font-semibold text-ink">{v}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-xl bg-ink px-3.5 py-2.5 text-[12px] leading-5 text-white/90">
              Is the 10.5% fixed for all ten years, or can it change? Many SBA 7(a) loans are variable.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Mark({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-ok-soft px-1 font-medium text-ok">{children}</span>;
}
function Placeholder({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-accent-soft px-1 font-medium text-accent-deep">{children}</span>;
}

export default async function Home() {
  const session = await auth();
  if (session?.user) {
    const role = session.user.role;
    redirect(role === "COUNSELOR" ? "/counselor" : role === "ADMIN" ? "/admin" : "/plans");
  }

  return (
    <div className="bg-grain flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <Wordmark />
        <Link href="/signin" className="rounded-lg px-3 py-2 text-sm font-medium text-ink-soft hover:bg-surface hover:text-ink">Sign in</Link>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6">
        <section className="grid items-center gap-14 pb-20 pt-10 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div className="animate-rise">
            <p className="inline-flex items-center gap-2 rounded-full border border-accent/25 bg-accent-soft px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent-deep">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />Small Business Development Center
            </p>
            <h1 className="font-display mt-6 text-[44px] font-medium leading-[1.04] text-ink md:text-[60px]">
              A business plan your lender will <em className="text-accent-deep">take seriously.</em>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-ink-soft">
              Work section by section with an AI advisor that asks for what only you know, looks up the market facts it can cite, and never fills a gap with a guess. Your SBDC counselor reviews it with you.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Link href="/signin" className="inline-flex h-12 items-center gap-2 rounded-xl bg-ink px-6 text-[15px] font-medium text-white shadow-[var(--shadow-button)] hover:bg-ink-deep">
                Start or continue a plan <span aria-hidden>→</span>
              </Link>
              <span className="text-sm text-muted">No password: we email you a secure link</span>
            </div>
          </div>
          <div className="animate-rise [animation-delay:120ms]"><ProductPreview /></div>
        </section>

        <section className="border-t border-line py-20">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">How it works</p>
          <h2 className="font-display mt-3 max-w-2xl text-4xl font-medium leading-tight text-ink">From a blank page to a reviewed plan, in three steps.</h2>
          <ol className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="relative rounded-2xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
                <span className="font-display text-5xl font-medium text-accent/40">{String(i + 1).padStart(2, "0")}</span>
                <p className="mt-3 text-lg font-semibold tracking-tight text-ink">{t}</p>
                <p className="mt-2 text-sm leading-6 text-muted">{d}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-t border-line py-20">
          <div className="grid gap-12 lg:grid-cols-[1fr_2fr]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Built for lenders and investors</p>
              <h2 className="font-display mt-3 text-4xl font-medium leading-tight text-ink">Nothing unverified reaches the bank.</h2>
              <p className="mt-4 text-[15px] leading-7 text-ink-soft">Two tracks: a lender-ready plan with a loan request summary and financial workbook, or an early-stage client profile and pitch deck for investors.</p>
            </div>
            <div className="grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2">
              {FEATURES.map(([icon, t, d]) => (
                <div key={t} className="bg-surface p-6">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-paper text-ink">
                    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={icon} /></svg>
                  </span>
                  <p className="mt-4 font-semibold text-ink">{t}</p>
                  <p className="mt-1.5 text-sm leading-6 text-muted">{d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mb-20 overflow-hidden rounded-3xl bg-ink px-8 py-14 text-center text-white md:px-16">
          <h2 className="font-display text-3xl font-medium md:text-4xl">Ready when you are.</h2>
          <p className="mx-auto mt-3 max-w-xl text-white/70">Sign in with your email. Your counselor sees your plan as soon as they&apos;re assigned to you.</p>
          <Link href="/signin" className="mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-accent px-6 text-[15px] font-semibold text-ink hover:bg-[#d89a2c]">
            Start or continue a plan <span aria-hidden>→</span>
          </Link>
        </section>
      </main>
      <footer className="mx-auto w-full max-w-6xl px-6 pb-10"><Disclaimer className="border-t border-line pt-6" /></footer>
    </div>
  );
}
