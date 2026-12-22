import Link from "next/link";
import { signOut } from "@/auth";
import { Wordmark } from "@/components/wordmark";
import { NavLinks } from "@/components/nav-links";
import type { SessionUser } from "@/lib/scope";

const NAV: Record<string, { href: string; label: string }[]> = {
  OWNER: [{ href: "/plans", label: "My plans" }],
  COUNSELOR: [{ href: "/counselor", label: "Clients" }],
  ADMIN: [
    { href: "/admin", label: "Admin" },
    { href: "/counselor", label: "All clients" },
  ],
};

const ROLE_LABEL = { OWNER: "Owner", COUNSELOR: "Counselor", ADMIN: "Admin" } as const;

function initials(s: string) {
  const parts = s.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function AppHeader({ user, wide = false }: { user: SessionUser; wide?: boolean }) {
  const who = user.name ?? user.email ?? "";
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/85 backdrop-blur supports-[backdrop-filter]:bg-surface/75">
      <div className={`mx-auto flex h-[60px] w-full items-center gap-8 ${wide ? "px-5" : "max-w-6xl px-6"}`}>
        <Link href="/" aria-label="Home"><Wordmark /></Link>
        <NavLinks links={NAV[user.role]} />
        <div className="ml-auto flex items-center gap-3 text-sm">
          <span className="hidden text-right leading-tight sm:block">
            <span className="block font-medium text-ink">{who}</span>
            <span className="block text-[11px] text-muted">{ROLE_LABEL[user.role]}</span>
          </span>
          <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-deep ring-1 ring-accent/25">{initials(who)}</span>
          <form action={async () => { "use server"; await signOut({ redirectTo: "/" }); }}>
            <button className="rounded-md px-2 py-1 text-sm font-medium text-muted hover:bg-paper hover:text-ink">Sign out</button>
          </form>
        </div>
      </div>
    </header>
  );
}
