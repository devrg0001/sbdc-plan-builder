"use client";

import { useState, useTransition } from "react";
import { Button, Card } from "@/components/ui";
import { deleteAccountAction, deleteBusinessAction } from "@/app/(app)/plans/actions";

function Confirm({ label, expected, hint, onConfirm }: { label: string; expected: string; hint: string; onConfirm: (typed: string) => Promise<{ error?: string } | undefined | void> }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-left text-sm font-medium text-danger hover:underline" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form
      className="mt-2 space-y-2 rounded-lg border border-danger/25 bg-danger-soft p-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await onConfirm(typed);
          if (r && r.error) setError(r.error);
        });
      }}
    >
      <p className="text-sm text-ink">{hint} This can&apos;t be undone. Type <span className="font-semibold">{expected}</span> to confirm.</p>
      <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label={`Type ${expected} to confirm`} autoFocus
        className="h-9 w-full max-w-sm rounded-md border border-line bg-surface px-3 text-sm" />
      <div className="flex gap-2">
        <button type="submit" disabled={pending || !typed.trim()} className="inline-flex h-9 items-center rounded-lg bg-danger px-4 text-sm font-medium text-white disabled:opacity-50">{pending ? "Deleting…" : "Delete permanently"}</button>
        <Button type="button" variant="ghost" className="h-9" onClick={() => { setOpen(false); setTyped(""); setError(null); }}>Cancel</Button>
      </div>
      {error && <p className="text-xs text-warn">{error}</p>}
    </form>
  );
}

export function DeleteData({ businesses, email, retentionDays }: { businesses: { id: string; name: string }[]; email: string; retentionDays: number | null }) {
  return (
    <Card className="mt-12 p-6">
      <div className="flex gap-4">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-paper text-ink-soft">
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><rect x="4" y="9" width="12" height="8" rx="2" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Your data</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-ink-soft">
            Your plans, uploaded documents and exports are stored encrypted and only you and your assigned counselor can see them.
            {retentionDays ? ` Your SBDC deletes a business's data after ${retentionDays} days without activity.` : ""} You can delete everything yourself at any time.
          </p>
          <details className="group mt-3">
            <summary className="inline-flex list-none items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
              <svg viewBox="0 0 12 12" className="h-3 w-3 transition-transform group-open:rotate-90" fill="currentColor" aria-hidden><path d="M4 2.5 8 6l-4 3.5z" /></svg>
              Delete data
            </summary>
            <ul className="mt-3 space-y-3 border-l-2 border-line pl-4">
              {businesses.map((b) => (
                <li key={b.id}>
                  <Confirm label={`Delete ${b.name} and all its plans`} expected={b.name}
                    hint={`This deletes ${b.name}: every plan, draft, chat message, uploaded document, financial model, comment and export.`}
                    onConfirm={(t) => deleteBusinessAction(b.id, t)} />
                </li>
              ))}
              <li>
                <Confirm label="Delete my account" expected={email} hint="This deletes your account and every business you alone own, then signs you out."
                  onConfirm={(t) => deleteAccountAction(t)} />
              </li>
            </ul>
          </details>
        </div>
      </div>
    </Card>
  );
}
