"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "@/components/ui";

const TABS = [
  ["", "Plan"],
  ["/documents", "Documents"],
  ["/financials", "Financials"],
  ["/research", "Research"],
  ["/review", "Review"],
  ["/exports", "Export"],
] as const;

/** Breadcrumb and tabs shared by every page under a plan, so the parts of a plan read as one place. */
export function PlanNav({ planId, businessName, owner }: { planId: string; businessName: string; owner: boolean }) {
  const path = usePathname();
  const base = `/plans/${planId}`;
  return (
    <div className="mb-8">
      <p className="flex items-center gap-2 text-sm text-muted">
        <Link href={owner ? "/plans" : "/counselor"} className="hover:text-ink">{owner ? "My plans" : "Clients"}</Link>
        <span aria-hidden className="text-line">/</span>
        <Link href={base} className="font-medium text-ink-soft hover:text-ink">{businessName}</Link>
      </p>
      <nav className="mt-4 flex gap-1 overflow-x-auto border-b border-line" aria-label="Plan sections">
        {TABS.map(([suffix, label]) => {
          const href = base + suffix;
          const active = suffix ? path.startsWith(href) : path === href;
          return (
            <Link
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors",
                active ? "border-accent text-ink" : "border-transparent text-muted hover:border-line hover:text-ink",
              )}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
