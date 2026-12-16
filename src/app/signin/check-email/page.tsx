import Link from "next/link";
import { Card } from "@/components/ui";

export default function CheckEmail() {
  const dev = process.env.NODE_ENV !== "production" && !process.env.EMAIL_SERVER;
  return (
    <main className="flex flex-1 items-center justify-center px-6">
      <Card className="w-full max-w-sm p-7">
        <h1 className="text-xl font-semibold tracking-tight">Check your email</h1>
        <p className="mt-2 text-sm leading-6 text-muted">We sent you a sign-in link. It expires in 30 minutes.</p>
        {dev && (
          <Link href="/dev/mailbox" className="mt-5 inline-flex h-10 items-center rounded-lg bg-ink px-4 text-sm font-medium text-white">
            Open dev mailbox
          </Link>
        )}
      </Card>
    </main>
  );
}
