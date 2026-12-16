import Link from "next/link";
import { getSessionUser } from "@/lib/dal";
import { signOut } from "@/auth";
import { Wordmark } from "@/components/wordmark";
import { Disclaimer } from "@/components/ui";

const NAV: Record<string, { href: string; label: string }[]> = {
  OWNER: [{ href: "/plans", label: "My plans" }],
  COUNSELOR: [{ href: "/counselor", label: "Clients" }],
  ADMIN: [
    { href: "/admin", label: "Admin" },
    { href: "/counselor", label: "All clients" },
  ],
};

const ROLE_LABEL = { OWNER: "Owner", COUNSELOR: "Counselor", ADMIN: "Admin" } as const;

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getSessionUser();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-8 px-6">
          <Link href="/"><Wordmark /></Link>
          <nav className="flex gap-1">
            {NAV[user.role].map((n) => (
              <Link key={n.href} href={n.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-ink-soft hover:bg-paper hover:text-ink">
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-muted sm:inline">{user.name ?? user.email}</span>
            <span className="rounded-full bg-paper px-2 py-0.5 text-xs font-medium text-ink-soft">{ROLE_LABEL[user.role]}</span>
            <form action={async () => { "use server"; await signOut({ redirectTo: "/" }); }}>
              <button className="text-sm font-medium text-ink-soft hover:text-ink">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">{children}</main>
      <footer className="mx-auto w-full max-w-6xl px-6 pb-8"><Disclaimer className="border-t border-line pt-5" /></footer>
    </div>
  );
}
