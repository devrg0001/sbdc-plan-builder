"use client";

import { useActionState, useState } from "react";
import { saveRetention } from "@/app/(app)/admin/actions";

export function RetentionForm({ days }: { days: number | null }) {
  const [state, action, pending] = useActionState(saveRetention, null);
  const [mode, setMode] = useState(days ? "days" : "forever");
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-1.5"><input type="radio" name="mode" value="forever" checked={mode === "forever"} onChange={() => setMode("forever")} /> Keep until the owner deletes it</label>
      <label className="flex items-center gap-1.5">
        <input type="radio" name="mode" value="days" checked={mode === "days"} onChange={() => setMode("days")} /> Delete after
        <input name="days" type="number" min={30} max={3650} defaultValue={days ?? 730} disabled={mode !== "days"} aria-label="Days of inactivity"
          className="h-8 w-24 rounded-md border border-line bg-surface px-2 disabled:opacity-50" /> days without activity
      </label>
      <button disabled={pending} className="h-8 rounded-md border border-line px-3 text-xs font-medium hover:bg-paper disabled:opacity-50">{pending ? "Saving…" : "Save"}</button>
      {state?.error && <span className="text-xs text-warn">{state.error}</span>}
      {state?.ok && <span className="text-xs text-ok">Saved</span>}
    </form>
  );
}
