"use client";

import { useMemo, useState, useTransition } from "react";
import type { WsCitation, WsFact, WsSection } from "./types";
import type { FactLite } from "@/lib/facts";
import { formatFactValue } from "@/lib/facts";
import { DraftView } from "./draft-view";
import { approve, saveOwnerDraft, answer, confirm, reject } from "@/app/(workspace)/plans/[planId]/actions";
import { Button, StatusDot, cx } from "@/components/ui";

export function SectionPanel({ planId, section, facts, citations, readOnly }: { planId: string; section: WsSection; facts: WsFact[]; citations: WsCitation[]; readOnly: boolean }) {
  const factMap = useMemo(() => new Map<string, FactLite>(facts.map((f) => [f.key, f])), [facts]);
  const open = facts.filter((f) => f.status === "NEEDED" || f.status === "PROPOSED");
  const [tab, setTab] = useState<"draft" | "input">("draft");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-end gap-1 border-b border-line px-4">
        {([["draft", "Draft"], ["input", "Needs your input"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={cx("-mb-px border-b-2 px-3 pb-2.5 text-sm font-medium", tab === k ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink")}>
            {l}
            {k === "input" && open.length > 0 && <span className="tabular ml-1.5 rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">{open.length}</span>}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "draft" ? <DraftTab key={section.key} planId={planId} section={section} facts={factMap} citations={citations} readOnly={readOnly} /> : <InputTab planId={planId} facts={open} readOnly={readOnly} />}
      </div>
    </div>
  );
}

function DraftTab({ planId, section, facts, citations, readOnly }: { planId: string; section: WsSection; facts: Map<string, FactLite>; citations: WsCitation[]; readOnly: boolean }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(section.markdown ?? "");
  const [msg, setMsg] = useState<{ tone: "ok" | "warn"; lines: string[] } | null>(null);
  const [pending, start] = useTransition();
  const required = section.items.filter((i) => !i.optional && !i.automatic);

  return (
    <div className="bg-paper/60 min-h-full px-6 py-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-[26px] font-medium leading-tight">{section.title}</h2>
          <p className="mt-1 text-xs text-muted">
            {section.approved ? "Approved by you" : section.markdown ? `Draft${section.draftSource === "owner" ? " · edited by you" : ""}` : "No draft yet"}
          </p>
        </div>
        {!readOnly && section.markdown && !editing && (
          <div className="flex shrink-0 gap-2">
            <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => { setText(section.markdown ?? ""); setEditing(true); setMsg(null); }}>Edit</Button>
            {section.approved ? (
              <span className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ok-soft px-3 text-xs font-medium text-ok">
                <svg viewBox="0 0 12 12" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m2.5 6.5 2.5 2 4.5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                Approved
              </span>
            ) : <Button className="h-8 px-3 text-xs" disabled={pending} onClick={() => start(async () => {
              const r = await approve(planId, section.key);
              if (r.error) setMsg({ tone: "warn", lines: [r.error] });
              else setMsg(r.pending.length ? { tone: "warn", lines: [`${r.confirmed.length} item(s) confirmed.`, ...r.pending.map((p) => `“${p.item}”: ${p.reason}`)] } : { tone: "ok", lines: [`Approved. ${r.confirmed.length} rubric item(s) confirmed.`] });
            })}>
              Approve section
            </Button>}
          </div>
        )}
      </div>

      {msg && (
        <div className={cx("mb-4 rounded-lg px-3 py-2 text-sm", msg.tone === "ok" ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>
          {msg.lines.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}

      {editing ? (
        <div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={16}
            className="w-full rounded-lg border border-line bg-surface p-3 font-mono text-[13px] leading-6 outline-none focus:border-ink focus:ring-2 focus:ring-ink/10" />
          <p className="mt-1.5 text-xs text-muted">Items like <code className="font-mono">{"{{fact:lease.monthly_rent}}"}</code> are your confirmed details; keep them so the plan updates if a figure changes.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" className="h-8 px-3 text-xs" onClick={() => setEditing(false)}>Cancel</Button>
            <Button className="h-8 px-3 text-xs" disabled={pending} onClick={() => start(async () => {
              const r = await saveOwnerDraft(planId, section.key, text);
              if (r.error) setMsg({ tone: "warn", lines: [r.error] });
              else { setEditing(false); setMsg({ tone: "ok", lines: ["Saved. Approve the section when you're happy with it."] }); }
            })}>Save changes</Button>
          </div>
        </div>
      ) : section.markdown ? (
        <article className="rounded-2xl border border-line bg-surface px-7 py-6 shadow-[var(--shadow-card)]">
          <DraftView markdown={section.markdown} facts={facts} citations={citations} />
        </article>
      ) : (
        <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
          The advisor will draft this section once it has what it needs. You&apos;ll be able to edit it here.
        </div>
      )}

      {section.markdown && (
        <p className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted">
          <span><span className="rounded bg-ok-soft/70 px-1">green</span> from your answers</span>
          <span><span className="rounded bg-accent-soft px-1">amber</span> suggested, needs your OK</span>
          <span><span className="rounded bg-warn-soft px-1 text-warn">[CONFIRM]</span> still needed</span>
        </p>
      )}

      <div className="mt-7 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Rubric checklist</h3>
          <span className="tabular text-xs font-medium text-ink-soft">{required.filter((i) => i.status === "CONFIRMED").length}/{required.length} confirmed</span>
        </div>
        <ul className="divide-y divide-line-soft">
          {section.items.map((it) => (
            <li key={it.key} className="flex items-start gap-3 py-2 text-sm">
              <span className="mt-1.5"><StatusDot status={it.status} /></span>
              <span className={cx("leading-6", it.status === "MISSING" ? "text-ink-soft" : "text-ink")}>
                {it.text}
                {it.automatic && <span className="ml-1.5 text-xs text-muted">(added automatically at export)</span>}
                {it.naReason && <span className="block text-xs text-muted">Not applicable: {it.naReason}</span>}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function InputTab({ planId, facts, readOnly }: { planId: string; facts: WsFact[]; readOnly: boolean }) {
  if (facts.length === 0)
    return <p className="px-6 py-10 text-center text-sm text-muted">Nothing waiting on you right now. The advisor adds items here when it needs a detail only you can provide.</p>;
  const proposed = facts.filter((f) => f.status === "PROPOSED");
  const needed = facts.filter((f) => f.status === "NEEDED");
  return (
    <div className="space-y-6 px-6 py-5">
      {proposed.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-muted">Suggestions to confirm</h3>
          <div className="space-y-2">{proposed.map((f) => <FactRow key={f.id} planId={planId} fact={f} readOnly={readOnly} />)}</div>
        </section>
      )}
      {needed.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-[0.12em] text-muted">Details we still need</h3>
          <div className="space-y-2">{needed.map((f) => <FactRow key={f.id} planId={planId} fact={f} readOnly={readOnly} />)}</div>
        </section>
      )}
    </div>
  );
}

function FactRow({ planId, fact, readOnly }: { planId: string; fact: WsFact; readOnly: boolean }) {
  const [value, setValue] = useState(fact.status === "PROPOSED" ? String(fact.value ?? "") : "");
  const [editing, setEditing] = useState(fact.status === "NEEDED");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => { const r = await answer(planId, fact.id, value); if (r.error) setErr(r.error); });

  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
      <p className="text-sm font-medium first-letter:uppercase">{fact.label}{fact.unit && fact.unit !== "USD" ? <span className="font-normal text-muted"> ({fact.unit})</span> : null}</p>
      {fact.prompt && <p className="mt-0.5 text-sm text-ink-soft">{fact.prompt}</p>}
      {fact.status === "PROPOSED" && !editing && (
        <p className="mt-1.5 rounded bg-accent-soft px-2 py-1 text-sm">{formatFactValue(fact)}</p>
      )}
      {!readOnly && (editing ? (
        <div className="mt-2 flex gap-2">
          <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()}
            placeholder={fact.example ? `e.g. ${fact.example}` : "Your answer"}
            className="h-9 min-w-0 flex-1 rounded-md border border-line px-2.5 text-sm outline-none focus:border-ink" />
          <Button className="h-9 px-3 text-xs" disabled={pending || !value.trim()} onClick={save}>Save</Button>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button className="h-8 px-3 text-xs" disabled={pending} onClick={() => start(() => confirm(planId, fact.id))}>Looks right</Button>
          <Button variant="secondary" className="h-8 px-3 text-xs" onClick={() => setEditing(true)}>Change</Button>
          <Button variant="ghost" className="h-8 px-3 text-xs" disabled={pending} onClick={() => start(() => reject(planId, fact.id))}>Not right</Button>
        </div>
      ))}
      {fact.status === "NEEDED" && fact.example && !editing && <p className="mt-1 text-xs text-muted">e.g. {fact.example}</p>}
      {err && <p className="mt-1 text-xs text-warn">{err}</p>}
    </div>
  );
}
