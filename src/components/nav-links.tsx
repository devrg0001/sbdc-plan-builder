"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

export function NavLinks({ links }: { links: { href: string; label: string }[] }) {
  const path = usePathname();
  // The longest matching prefix wins, so "/plans/x" lights up "My plans" but not a sibling.
  const active = links.map((l) => l.href).filter((h) => path === h || path.startsWith(h + "/")).sort((a, b) => b.length - a.length)[0];
  return (
    <nav className="flex gap-1">
      {links.map((n) => (
        <Link
          key={n.href}
          href={n.href}
          aria-current={n.href === active ? "page" : undefined}
          className={cx(
            "relative rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
            n.href === active ? "text-ink after:absolute after:inset-x-3 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-accent" : "text-muted hover:bg-paper hover:text-ink",
          )}
        >
          {n.label}
        </Link>
      ))}
    </nav>
  );
}
