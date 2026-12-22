"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { submitReview } from "@/app/(workspace)/plans/[planId]/documents/actions";
import type { ReviewRow } from "@/lib/documents";
import type { Check, PersonSuggestion } from "@/lib/extraction/doc-types";
import { formatFactValue } from "@/lib/facts";
import { Badge, Button, cx } from "@/components/ui";

type Kind = "OWNER" | "MANAGER" | "EMPLOYEE" | "ADVISOR";

interface Props {
  planId: string;
  docId: string;
  filename: string;
  mimeType: string;
  textPreview: string | null;
  pageCount: number | null;
  fileUrl: string;
  docTypeLabel: string | null;
  reviewed: boolean;
  summary: string;
  notes: string[];
  checks: Check[];
  rows: ReviewRow[];
  person: PersonSuggestion | null;
  usdFacts: { key: string; label: string }[];
  readOnly: boolean;
}

interface RowState {
  accept: boolean;
  key: string;
  value: string;
}

export function ReviewScreen(p: Props) {
  const [page, setPage] = useState(1);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const failed = p.checks.filter((c) => !c.ok);
  const [rows, setRows] = useState<Record<string, RowState>>(() =>
    Object.fromEntries(p.rows.map((r) => [r.id, { accept: !p.readOnly && !p.reviewed, key: r.key, value: r.value }])),
  );
  const [person, setPerson] = useState(() => (p.person ? { accept: !p.readOnly && !p.reviewed, name: p.person.name, kind: "OWNER" as Kind, background: p.person.background } : null));
  const isPdf = p.mimeType === "application/pdf";
  const viewer = isPdf ? `${p.fileUrl}#page=${page}&view=FitH&navpanes=0` : p.fileUrl;
  const accepted = Object.values(rows).filter((r) => r.accept).length + (person?.accept ? 1 : 0);
  const editable = !p.readOnly && !p.reviewed;

  function save() {
    setError(null);
    start(async () => {
      const res = await submitReview(p.planId, p.docId, {
        decisions: p.rows.map((r) => {
          const s = rows[r.id];
          return { id: r.id, accept: s.accept, key: s.key, label: r.label, value: s.value, unit: r.unit, page: r.page, edited: s.value.trim() !== r.value };
        }),
        person,
      });
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] overflow-hidden">
      {/* Left: the document itself */}
      <section className="flex min-h-0 flex-col border-r border-line bg-[#e9e7e1]">
        <div className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-surface px-5 text-sm">
          <Link href={`/plans/${p.planId}/documents`} className="text-muted hover:text-ink">← Documents</Link>
          <span className="truncate font-medium" title={p.filename}>{p.filename}</span>
          {isPdf && p.pageCount && p.pageCount > 1 && (
            <span className="ml-auto flex items-center gap-1 text-xs text-muted">
              Page
              <select value={page} onChange={(e) => setPage(Number(e.target.value))} className="rounded border border-line bg-surface px-1 py-0.5">
                {Array.from({ length: p.pageCount }, (_, i) => (
                  <option key={i} value={i + 1}>{i + 1}</option>
                ))}
              </select>
              of {p.pageCount}
            </span>
          )}
        </div>
        {p.textPreview !== null ? (
          <div className="min-h-0 flex-1 overflow-auto p-4">
            <p className="mb-2 text-xs text-muted">Text read from the file (identifiers masked). <a href={p.fileUrl} className="underline underline-offset-2">Download the original</a></p>
            <pre className="whitespace-pre-wrap rounded bg-white p-4 font-mono text-xs leading-5 text-ink shadow">{p.textPreview}</pre>
          </div>
        ) : isPdf ? (
          // key forces a reload so the viewer actually jumps to the page
          <iframe key={page} src={viewer} title={p.filename} className="min-h-0 w-full flex-1 bg-white" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <div className="min-h-0 flex-1 overflow-auto p-4"><img src={viewer} alt={p.filename} className="mx-auto max-w-full shadow" /></div>
        )}
      </section>

      {/* Right: what we read */}
      <section className="flex min-h-0 flex-col bg-surface">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="flex flex-wrap items-center gap-2">
            {p.docTypeLabel && <Badge>{p.docTypeLabel}</Badge>}
            {p.reviewed && <Badge tone="ok">Reviewed</Badge>}
            {p.readOnly && <Badge>Read-only</Badge>}
          </div>
          {p.summary && <p className="mt-2 text-sm leading-6 text-ink-soft">{p.summary}</p>}

          {p.checks.length > 0 && (
            <div className="mt-4 space-y-1.5">
              {p.checks.map((c) => (
                <p key={c.id} className={cx("flex gap-2 rounded-lg px-3 py-2 text-sm", c.ok ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>
                  <span aria-hidden>{c.ok ? "✓" : "!"}</span>
                  <span>{c.message}</span>
                </p>
              ))}
              {failed.length > 0 && <p className="text-xs text-muted">A total that doesn&apos;t add up may be a misread or an error in the document itself. Compare it with the page before confirming.</p>}
            </div>
          )}

          {p.notes.length > 0 && (
            <div className="mt-4 rounded-lg border border-line px-3 py-2.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Worth a look</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-ink-soft">
                {p.notes.map((n, i) => <li key={i}>{n}</li>)}
              </ul>
            </div>
          )}

          <h2 className="mt-6 text-sm font-semibold">Figures for your plan</h2>
          {p.rows.length === 0 && !p.person && <p className="mt-2 text-sm text-muted">Nothing on this document maps to a plan figure.</p>}
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {p.rows.map((r) => {
              const s = rows[r.id];
              const shown = formatFactValue({ value: s.value, unit: r.unit });
              return (
                <li key={r.id} className={cx("px-3 py-3", !s.accept && editable && "opacity-60")}>
                  <div className="flex items-start gap-3">
                    {editable && (
                      <input type="checkbox" checked={s.accept} aria-label={`Use ${r.label}`} className="mt-1 h-4 w-4 accent-ink"
                        onChange={(e) => setRows((x) => ({ ...x, [r.id]: { ...s, accept: e.target.checked } }))} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-medium">{r.label}</p>
                        {r.page && (
                          <button type="button" onClick={() => setPage(r.page!)} className="shrink-0 text-xs text-muted underline-offset-2 hover:text-ink hover:underline">
                            p. {r.page}
                          </button>
                        )}
                      </div>
                      {editable ? (
                        <input value={s.value} onChange={(e) => setRows((x) => ({ ...x, [r.id]: { ...s, value: e.target.value } }))}
                          className="mt-1 h-9 w-full rounded-md border border-line px-2.5 text-sm" aria-label={`${r.label} value`} />
                      ) : (
                        <p className="mt-0.5 text-sm">{shown}</p>
                      )}
                      {editable && r.unit && s.value && <p className="mt-0.5 text-xs text-muted">Saved as {shown}</p>}
                      {r.chooseKey && editable && (
                        <label className="mt-2 block text-xs text-muted">
                          Use this for
                          <select value={s.key} onChange={(e) => setRows((x) => ({ ...x, [r.id]: { ...s, key: e.target.value } }))}
                            className="mt-1 block w-full truncate rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink">
                            <option value={r.newKey}>A new figure: {r.label}</option>
                            {p.usdFacts.filter((f) => f.key !== r.newKey).map((f) => (
                              <option key={f.key} value={f.key}>{f.label}</option>
                            ))}
                          </select>
                        </label>
                      )}
                      {r.current && (
                        <p className="mt-1.5 rounded bg-accent-soft px-2 py-1 text-xs text-accent-deep">
                          Your plan currently says {formatFactValue({ value: r.current.value, unit: r.unit })}
                          {r.current.status === "CONFIRMED" ? " (you confirmed it)" : ""}. Confirming replaces it with the document&apos;s figure.
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
            {person && p.person && (
              <li className={cx("px-3 py-3", !person.accept && editable && "opacity-60")}>
                <div className="flex items-start gap-3">
                  {editable && (
                    <input type="checkbox" checked={person.accept} aria-label="Add to management team" className="mt-1 h-4 w-4 accent-ink"
                      onChange={(e) => setPerson({ ...person, accept: e.target.checked })} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-medium">Background for {person.name}</p>
                      {p.person.page && <button type="button" onClick={() => setPage(p.person!.page!)} className="text-xs text-muted hover:underline">p. {p.person.page}</button>}
                    </div>
                    {editable ? (
                      <>
                        <textarea value={person.background} onChange={(e) => setPerson({ ...person, background: e.target.value })} rows={4}
                          className="mt-1 w-full rounded-md border border-line px-2.5 py-1.5 text-sm leading-5" aria-label="Background" />
                        <label className="mt-1 block text-xs text-muted">
                          Role on the team
                          <select value={person.kind} onChange={(e) => setPerson({ ...person, kind: e.target.value as Kind })} className="ml-2 rounded border border-line bg-surface px-1.5 py-1 text-xs text-ink">
                            <option value="OWNER">Owner</option>
                            <option value="MANAGER">Manager</option>
                            <option value="EMPLOYEE">Employee</option>
                            <option value="ADVISOR">Advisor</option>
                          </select>
                        </label>
                      </>
                    ) : (
                      <p className="mt-0.5 text-sm leading-6">{person.background}</p>
                    )}
                  </div>
                </div>
              </li>
            )}
          </ul>
        </div>

        {editable && (
          <div className="flex shrink-0 items-center gap-3 border-t border-line bg-surface px-6 py-3">
            <Button onClick={save} disabled={pending}>
              {pending ? "Saving…" : accepted > 0 ? `Confirm ${accepted} figure${accepted > 1 ? "s" : ""}` : "Use none of these"}
            </Button>
            <p className="text-xs leading-4 text-muted">Unticked figures are left out. Edited values are saved as your correction.</p>
            {error && <p className="text-sm text-warn">{error}</p>}
          </div>
        )}
      </section>
    </div>
  );
}
