"use client";

import { useState, useTransition } from "react";
import { Button, cx } from "@/components/ui";
import { addCompetitorAction, confirmCompetitorAction, removeCompetitorAction, runMarketData, saveCounty } from "@/app/(workspace)/plans/[planId]/research/actions";
import { confirm as confirmFact, reject as rejectFact } from "@/app/(workspace)/plans/[planId]/actions";

export function MarketDataButton({ planId, county }: { planId: string; county: string | null }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState(county ?? "");
  const [result, setResult] = useState<{ recorded: number; unavailable: { source: string; reason: string }[]; needs: string[] } | null>(null);
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-xs text-muted">County</span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => value !== (county ?? "") && start(() => saveCounty(planId, value))}
            placeholder="e.g. Northampton"
            className="h-10 w-52 rounded-lg border border-line bg-surface px-3 text-sm"
          />
        </label>
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              if (value !== (county ?? "")) await saveCounty(planId, value);
              setResult(await runMarketData(planId));
            })
          }
        >
          {pending ? "Looking up…" : "Pull public data"}
        </Button>
      </div>
      {result && (
        <div className="mt-3 space-y-1 text-sm">
          <p className={result.recorded ? "text-ok" : "text-ink-soft"}>{result.recorded ? `Added ${result.recorded} figures for you to confirm below.` : "No new figures."}</p>
          {result.needs.map((n) => <p key={n} className="text-warn">Needed: {n}</p>)}
          {result.unavailable.map((u) => <p key={u.source} className="text-muted">{u.source}: {u.reason}</p>)}
        </div>
      )}
    </div>
  );
}

export function FactDecision({ planId, factId }: { planId: string; factId: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-2">
      <button disabled={pending} onClick={() => start(() => confirmFact(planId, factId))} className="rounded-md bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok hover:brightness-95">Confirm</button>
      <button disabled={pending} onClick={() => start(() => rejectFact(planId, factId))} className="rounded-md px-2.5 py-1 text-xs text-muted hover:bg-paper">Reject</button>
    </div>
  );
}

interface Fields {
  name: string;
  location: string | null;
  background: string | null;
  pros: string[];
  cons: string[];
}

const lines = (s: string) => s.split("\n").map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);

export function CompetitorEditor({ planId, id, initial, confirmed, readOnly }: { planId: string; id: string | null; initial: Fields; confirmed: boolean; readOnly: boolean }) {
  const [editing, setEditing] = useState(id === null);
  const [f, setF] = useState({ name: initial.name, location: initial.location ?? "", background: initial.background ?? "", pros: initial.pros.join("\n"), cons: initial.cons.join("\n") });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const payload = () => ({ name: f.name, location: f.location || null, background: f.background || null, pros: lines(f.pros), cons: lines(f.cons) });
  const save = () =>
    start(async () => {
      const r = id ? await confirmCompetitorAction(planId, id, payload()) : await addCompetitorAction(planId, payload());
      if (r.error) setError(r.error);
      else {
        setError(null);
        setEditing(false);
        if (!id) setF({ name: "", location: "", background: "", pros: "", cons: "" });
      }
    });

  if (!editing)
    return (
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">{initial.name}</h3>
            {initial.location && <p className="text-xs text-muted">{initial.location}</p>}
          </div>
          {!readOnly && (
            <div className="flex gap-2">
              {!confirmed && <Button onClick={save} disabled={pending}>Confirm</Button>}
              <Button variant="secondary" onClick={() => setEditing(true)} disabled={pending}>Edit</Button>
              <Button variant="ghost" onClick={() => start(() => removeCompetitorAction(planId, id!))} disabled={pending}>Remove</Button>
            </div>
          )}
        </div>
        {initial.background && <p className="mt-2 text-sm leading-6 text-ink-soft">{initial.background}</p>}
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <List title="Strengths" items={initial.pros} tone="ok" />
          <List title="Weaknesses" items={initial.cons} tone="warn" />
        </div>
      </div>
    );

  const input = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Name</span><input className={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Location</span><input className={input} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></label>
      </div>
      <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Background</span><textarea rows={3} className={input} value={f.background} onChange={(e) => setF({ ...f, background: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Strengths (one per line)</span><textarea rows={4} className={input} value={f.pros} onChange={(e) => setF({ ...f, pros: e.target.value })} /></label>
        <label className="text-sm"><span className="mb-1 block text-xs text-muted">Weaknesses (one per line)</span><textarea rows={4} className={input} value={f.cons} onChange={(e) => setF({ ...f, cons: e.target.value })} /></label>
      </div>
      {error && <p className="text-sm text-warn">{error}</p>}
      <div className="flex gap-2">
        <Button onClick={save} disabled={pending}>{id ? "Save and confirm" : "Add competitor"}</Button>
        {id && <Button variant="secondary" onClick={() => setEditing(false)} disabled={pending}>Cancel</Button>}
      </div>
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: "ok" | "warn" }) {
  return (
    <div>
      <p className={cx("text-xs font-semibold uppercase tracking-wide", tone === "ok" ? "text-ok" : "text-warn")}>{title}</p>
      {items.length ? (
        <ul className="mt-1 space-y-1 text-sm text-ink-soft">{items.map((x) => <li key={x}>• {x}</li>)}</ul>
      ) : (
        <p className="mt-1 text-sm text-muted">None listed</p>
      )}
    </div>
  );
}
