import Link from "next/link";
import { Card, Disclaimer, Button } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";
import { SignInForm } from "./signin-form";
import { signInWithGoogle } from "./actions";

const DEMO_ACCOUNTS = [
  ["owner@demo-sbdc.test", "Business owner"],
  ["counselor@demo-sbdc.test", "SBDC counselor"],
  ["admin@demo-sbdc.test", "Admin"],
];

export default async function SignInPage({ searchParams }: PageProps<"/signin">) {
  const { error } = await searchParams;
  const google = Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET);
  const dev = process.env.NODE_ENV !== "production";

  return (
    <main className="grid flex-1 lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col">
        <div aria-hidden className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-accent/20 blur-3xl" />
        <div aria-hidden className="absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-white/5 blur-3xl" />
        <Link href="/" className="relative"><Wordmark inverse /></Link>
        <div className="relative mt-auto max-w-md">
          <p className="font-display text-[34px] font-medium leading-tight">&ldquo;Never fill a gap with a guess.&rdquo;</p>
          <p className="mt-4 text-[15px] leading-7 text-white/65">
            The advisor drafts from what you tell it, the documents you upload and research it can cite. Anything unconfirmed stays a visible placeholder until you sign off on it.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-white/80">
            {["SBDC rubric, section by section", "Financials calculated in code", "Your counselor reviews and scores"].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-accent/20 text-accent">
                  <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m2.5 6.5 2.5 2 4.5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                {t}
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="bg-grain flex items-center justify-center px-6 py-16">
        <div className="animate-rise w-full max-w-sm">
          <Link href="/" className="mb-10 inline-block lg:hidden"><Wordmark /></Link>
          <h1 className="font-display text-4xl font-medium text-ink">Welcome</h1>
          <p className="mt-2 mb-8 text-[15px] leading-7 text-muted">Sign in or create your account. We&apos;ll email you a secure link; there&apos;s no password to remember.</p>
          {error && (
            <p className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
              {error === "NoOrganization" ? "Your account isn't linked to an SBDC center yet. Contact your counselor." : "That sign-in link didn't work. Please request a new one."}
            </p>
          )}
          <SignInForm />
          {google && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
              <form action={signInWithGoogle}>
                <Button variant="secondary" className="h-11 w-full" type="submit">Continue with Google</Button>
              </form>
            </>
          )}

          {dev && (
            <Card className="mt-8 p-4 text-sm shadow-none">
              <p className="flex items-center gap-2 font-medium text-ink"><span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-accent-deep">Dev</span>Local demo accounts</p>
              <ul className="mt-2 space-y-1 text-muted">
                {DEMO_ACCOUNTS.map(([email, role]) => (
                  <li key={email}><code className="font-mono text-xs text-ink-soft">{email}</code> · {role}</li>
                ))}
              </ul>
              <p className="mt-2 text-muted">Links appear in the <Link href="/dev/mailbox" className="font-medium text-ink underline underline-offset-2">dev mailbox</Link>.</p>
            </Card>
          )}
          <Disclaimer className="mt-8" />
        </div>
      </div>
    </main>
  );
}
