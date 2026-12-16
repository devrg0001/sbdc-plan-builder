"use client";

import { useMemo, useState, useTransition } from "react";
import type { FactLite } from "@/lib/facts";
import { DraftView } from "@/components/workspace/draft-view";
import type { WsCitation } from "@/components/workspace/types";
import { Button, cx } from "@/components/ui";
import { commentAction, resolveAction, scoreAction, statusAction } from "@/app/(workspace)/plans/[planId]/review/actions";

type C = { id: string; body: string; resolved: boolean; createdAt: string; author: string; authorRole: string; mine: boolean };

export function CommentThread({ planId, sectionKey, comments }: { planId: string; sectionKey: string | null; comments: C[] }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [showResolved, setShowResolved] = useState(false);
  const open = comments.filter((c) => !c.resolved);
  const shown = showResolved ? comments : open;
  return (
    <div className="space-y-2">
      {shown.map((c) => (
        <div key={c.id} className={cx("rounded-lg border px-3 py-2 text-sm", c.resolved ? "border-line bg-paper/40 text-muted" : c.authorRole === "OWNER" ? "border-line bg-surface" : "border-accent/30 bg-accent-soft/40")}>
          <div className="flex items-baseline justify-between gap-3 text-xs text-muted">
            <span><span className="font-medium text-ink-soft">{c.author}</span> · {c.authorRole === "OWNER" ? "owner" : "counselor"} · {new Date(c.createdAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
            <button className="hover:text-ink" disabled={pending} onClick={() => start(() => resolveAction(planId, c.id, !c.resolved))}>{c.resolved ? "Reopen" : "Resolve"}</button>
          </div>
          <p className="mt-1 whitespace-pre-wrap leading-6">{c.body}</p>
        </div>
      ))}
      {comments.length > open.length && (
        <button className="text-xs text-muted hover:text-ink" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? "Hide resolved" : `Show ${comments.length - open.length} resolved`}
        </button>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await commentAction(planId, sectionKey, text);
            if (r.error) setError(r.error);
            else { setText(""); setError(null); }
          });
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Add a comment…" aria-label="Add a comment"
          className="min-h-9 flex-1 resize-y rounded-md border border-line bg-surface px-3 py-1.5 text-sm" />
        <Button type="submit" variant="secondary" disabled={pending || !text.trim()}>{pending ? "Saving…" : "Comment"}</Button>
      </form>
      {error && <p className="text-xs text-warn">{error}</p>}
    </div>
  );
}

const SCORES = [
  { v: "MET", label: "Met", cls: "bg-ok text-white" },
  { v: "PARTIAL", label: "Partial", cls: "bg-warn-soft text-warn" },
  { v: "NOT_MET", label: "Not met", cls: "bg-[#FBE3E3] text-[#A12B2B]" },
] as const;

export function ScoreControl({ planId, itemId, score, comment, canScore }: { planId: string; itemId: string; score: string | null; comment: string | null; canScore: boolean }) {
  const [note, setNote] = useState(comment ?? "");
  const [pending, start] = useTransition();
  if (!canScore) {
    const s = SCORES.find((x) => x.v === score);
    return (
      <div className="text-right text-xs">
        {s ? <span className={cx("rounded-full px-2 py-0.5 font-medium", s.cls)}>{s.label}</span> : <span className="text-muted">Not scored</span>}
        {comment && <p className="mt-1 max-w-64 text-left text-muted">{comment}</p>}
      </div>
    );
  }
  const save = (s: string | null) => start(() => scoreAction(planId, itemId, s, note));
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex overflow-hidden rounded-md border border-line text-xs" role="group" aria-label="Score">
        {SCORES.map((s) => (
          <button key={s.v} disabled={pending} onClick={() => save(score === s.v ? null : s.v)} aria-pressed={score === s.v}
            className={cx("px-2.5 py-1 font-medium", score === s.v ? s.cls : "bg-surface text-ink-soft hover:bg-paper")}>{s.label}</button>
        ))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (comment ?? "") && score && save(score)} placeholder="Scoring comment"
        aria-label="Scoring comment" className="h-7 w-64 rounded-md border border-line bg-surface px-2 text-xs" />
    </div>
  );
}

export function StatusButton({ planId, status, label, variant = "primary" }: { planId: string; status: "SUBMITTED_FOR_REVIEW" | "REVIEWED" | "IN_PROGRESS"; label: string; variant?: "primary" | "secondary" }) {
  const [pending, start] = useTransition();
  return <Button variant={variant} disabled={pending} onClick={() => start(() => statusAction(planId, status))}>{pending ? "Saving…" : label}</Button>;
}

export function ReviewDraft({ markdown, facts, citations }: { markdown: string; facts: FactLite[]; citations: WsCitation[] }) {
  const map = useMemo(() => new Map(facts.map((f) => [f.key, f])), [facts]);
  return <DraftView markdown={markdown} facts={map} citations={citations} />;
}
