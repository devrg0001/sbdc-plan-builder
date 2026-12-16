import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="text-xs font-medium uppercase tracking-[0.14em] text-muted">404</p>
      <h1 className="text-2xl font-semibold">We couldn&apos;t find that page</h1>
      <Link href="/" className="mt-3 text-sm font-medium underline underline-offset-2">Go home</Link>
    </main>
  );
}
