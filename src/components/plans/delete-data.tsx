"use client";

import { useState, useTransition } from "react";
import { Button, Card } from "@/components/ui";
import { deleteAccountAction, deleteBusinessAction } from "@/app/(app)/plans/actions";

function Confirm({ label, expected, hint, onConfirm }: { label: string; expected: string; hint: string; onConfirm: (typed: string) => Promise<{ error?: string } | undefined | void> }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-left text-sm font-medium text-[#A12B2B] hover:underline" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form
      className="mt-2 space-y-2 rounded-lg border border-[#E8B4B4] bg-[#FDF3F3] p-3"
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
        <button type="submit" disabled={pending || !typed.trim()} className="inline-flex h-9 items-center rounded-lg bg-[#A12B2B] px-4 text-sm font-medium text-white disabled:opacity-50">{pending ? "Deleting…" : "Delete permanently"}</button>
        <Button type="button" variant="ghost" className="h-9" onClick={() => { setOpen(false); setTyped(""); setError(null); }}>Cancel</Button>
      </div>
      {error && <p className="text-xs text-warn">{error}</p>}
    </form>
  );
}

export function DeleteData({ businesses, email, retentionDays }: { businesses: { id: string; name: string }[]; email: string; retentionDays: number | null }) {
  return (
    <Card className="mt-10 p-5">
      <h2 className="text-sm font-semibold">Your data</h2>
      <p className="mt-1 text-sm text-ink-soft">
        Your plans, uploaded documents and exports are stored encrypted and only you and your assigned counselor can see them.
        {retentionDays ? ` Your SBDC deletes a business's data after ${retentionDays} days without activity.` : ""} You can delete everything yourself at any time.
      </p>
      <ul className="mt-3 space-y-3">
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
    </Card>
  );
}
