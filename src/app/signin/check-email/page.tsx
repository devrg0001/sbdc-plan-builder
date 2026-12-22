import Link from "next/link";
import { Card } from "@/components/ui";
import { Wordmark } from "@/components/wordmark";

export default function CheckEmail() {
  const dev = process.env.NODE_ENV !== "production" && !process.env.EMAIL_SERVER;
  return (
    <main className="bg-grain flex flex-1 flex-col items-center justify-center px-6">
      <Link href="/" className="mb-8"><Wordmark /></Link>
      <Card className="animate-rise w-full max-w-sm p-8 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent-deep">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m4 7 8 6 8-6" strokeLinejoin="round" /></svg>
        </span>
        <h1 className="font-display mt-5 text-2xl font-medium">Check your email</h1>
        <p className="mt-2 text-sm leading-6 text-muted">We sent you a sign-in link. It expires in 30 minutes.</p>
        {dev && (
          <Link href="/dev/mailbox" className="mt-6 inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white shadow-[var(--shadow-button)]">
            Open dev mailbox
          </Link>
        )}
      </Card>
    </main>
  );
}
