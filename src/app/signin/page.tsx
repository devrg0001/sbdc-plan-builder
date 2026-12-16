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
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 inline-block"><Wordmark /></Link>
        <Card className="p-7">
          <h1 className="text-xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1 mb-6 text-sm leading-6 text-muted">We&apos;ll email you a secure link. No password to remember.</p>
          {error && (
            <p className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
              {error === "NoOrganization" ? "Your account isn't linked to an SBDC center yet. Contact your counselor." : "That sign-in link didn't work. Please request a new one."}
            </p>
          )}
          <SignInForm />
          {google && (
            <form action={signInWithGoogle} className="mt-3">
              <Button variant="secondary" className="w-full" type="submit">Continue with Google</Button>
            </form>
          )}
        </Card>

        {dev && (
          <div className="mt-6 rounded-xl border border-dashed border-line p-4 text-sm">
            <p className="font-medium text-ink">Local demo accounts</p>
            <ul className="mt-2 space-y-1 text-muted">
              {DEMO_ACCOUNTS.map(([email, role]) => (
                <li key={email}><code className="font-mono text-xs text-ink-soft">{email}</code> · {role}</li>
              ))}
            </ul>
            <p className="mt-2 text-muted">Links appear in the <Link href="/dev/mailbox" className="font-medium text-ink underline underline-offset-2">dev mailbox</Link>.</p>
          </div>
        )}
        <Disclaimer className="mt-6" />
      </div>
    </main>
  );
}
