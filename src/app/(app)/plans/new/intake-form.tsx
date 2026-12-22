"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPlan, suggestNaics, type NaicsResult } from "./actions";
import { Button, Card, cx } from "@/components/ui";

const STAGES = [
  ["IDEA", "Idea", "Still shaping the concept"],
  ["STARTUP", "Startup", "Getting ready to open"],
  ["EXISTING", "Existing", "Already operating"],
  ["EXPANSION", "Expansion", "Growing an existing business"],
  ["ACQUISITION", "Acquisition", "Buying a business"],
] as const;

const LEGAL = [
  ["UNDECIDED", "Not decided yet"], ["SOLE_PROPRIETORSHIP", "Sole proprietorship"], ["PARTNERSHIP", "Partnership"], ["LLC", "LLC"],
  ["S_CORP", "S corporation"], ["C_CORP", "C corporation"], ["NONPROFIT", "Nonprofit"], ["OTHER", "Other"],
] as const;

export const inputCls = "h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none placeholder:text-missing focus:border-ink focus:ring-2 focus:ring-ink/10";

export interface IntakeInitial {
  name?: string | null;
  stage?: string | null;
  industry?: string | null;
  city?: string | null;
  state?: string | null;
  legalForm?: string | null;
  track?: string | null;
}

/** Where a prefilled field came from, shown beside it so the owner knows what to check. */
export type FieldHints = Partial<Record<keyof IntakeInitial, string>>;

function FromChip({ text }: { text?: string }) {
  if (!text) return null;
  return <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-deep">{text}</span>;
}

function Field({ label, hint, from, error, children }: { label: string; hint?: string; from?: string; error?: string[]; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-2 text-sm font-medium text-ink">
        {label}
        <FromChip text={from} />
      </span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-warn">{error[0]}</span>}
    </label>
  );
}

export function IntakeForm({
  initial = {},
  hints = {},
  naicsInitial,
  details,
  intro,
  extra,
  onCreated,
  submitLabel = "Create plan and meet your advisor",
}: {
  initial?: IntakeInitial;
  hints?: FieldHints;
  naicsInitial?: NaicsResult | null;
  /** JSON of the quick-start details as the owner left them (see actions.ts DetailIn). */
  details?: string;
  intro?: string;
  /** Rendered between the business card and the track card (the quick-start details list). */
  extra?: React.ReactNode;
  /** Runs after the plan exists (e.g. to upload the quick-start files); then we open the plan. */
  onCreated?: (planId: string) => Promise<void>;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(createPlan, undefined);
  const first = naicsInitial?.suggestions[0];
  const [industry, setIndustry] = useState(initial.industry ?? "");
  const [naics, setNaics] = useState({ code: first?.code ?? "", title: first?.title ?? "" });
  const [sugg, setSugg] = useState<NaicsResult | null>(naicsInitial?.suggestions.length ? naicsInitial : null);
  const [suggesting, startSuggest] = useTransition();
  const [finishing, setFinishing] = useState<string | null>(null);
  const e = state?.errors ?? {};

  useEffect(() => {
    const id = state?.planId;
    if (!id) return;
    (async () => {
      if (onCreated) {
        setFinishing("Adding your files to the plan…");
        await onCreated(id);
      }
      setFinishing("Opening your plan…");
      router.push(`/plans/${id}`);
    })();
    // Runs once per created plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.planId]);

  const busy = pending || !!finishing;
  const stage = initial.stage ?? "STARTUP";
  const track = initial.track ?? "LENDING";

  return (
    <form action={action} className="space-y-6">
      {details !== undefined && <input type="hidden" name="details" value={details} />}
      {intro && <input type="hidden" name="intro" value={intro} />}
      <Card className="space-y-5 p-6">
        <h2 className="font-semibold">About the business</h2>
        <Field label="Business name" hint="As it will appear on the plan." from={hints.name} error={e.name}>
          <input name="name" className={inputCls} defaultValue={initial.name ?? ""} placeholder="e.g. Harbor Light Coffee Roasters" required />
        </Field>

        <fieldset>
          <legend className="mb-2 flex items-center gap-2 text-sm font-medium">
            Stage <FromChip text={hints.stage} />
          </legend>
          <div className="grid gap-2 sm:grid-cols-5">
            {STAGES.map(([v, l, d]) => (
              <label key={v} className="cursor-pointer">
                <input type="radio" name="stage" value={v} defaultChecked={v === stage} className="peer sr-only" />
                <span className="block h-full rounded-lg border border-line p-3 text-sm peer-checked:border-ink peer-checked:bg-paper peer-focus-visible:ring-2 peer-focus-visible:ring-ink/20">
                  <span className="block font-medium">{l}</span>
                  <span className="block text-xs text-muted">{d}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="What does the business do?" hint="One sentence is enough." from={hints.industry} error={e.industry}>
          <input name="industry" className={inputCls} value={industry} onChange={(ev) => setIndustry(ev.target.value)} placeholder="e.g. Coffee shop with a small-batch roastery and wholesale to local cafés" required />
        </Field>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="NAICS industry code (optional)" hint="Used to look up industry data. We can suggest one." from={first ? "Suggested" : undefined} error={e.naicsCode}>
            <input name="naicsCode" className={inputCls} inputMode="numeric" maxLength={6} value={naics.code} onChange={(ev) => setNaics({ code: ev.target.value, title: "" })} placeholder="6 digits" />
          </Field>
          <Button type="button" variant="secondary" disabled={suggesting || industry.trim().length < 3} onClick={() => startSuggest(async () => setSugg(await suggestNaics(industry)))}>
            {suggesting ? "Suggesting…" : sugg ? "Suggest again" : "Suggest a code"}
          </Button>
        </div>
        <input type="hidden" name="naicsTitle" value={naics.title} />
        {sugg?.error && <p className="text-sm text-muted">{sugg.error}</p>}
        {sugg && sugg.suggestions.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-muted">Suggested codes. Pick the closest fit, or ask your counselor.</p>
            {sugg.suggestions.map((s) => (
              <button type="button" key={s.code} onClick={() => setNaics({ code: s.code, title: s.title })}
                className={cx("block w-full rounded-lg border p-3 text-left text-sm", naics.code === s.code ? "border-ink bg-paper" : "border-line hover:bg-paper")}>
                <span className="font-mono text-xs text-ink-soft">{s.code}</span> <span className="font-medium">{s.title}</span>
                <span className="mt-0.5 block text-xs text-muted">{s.why}</span>
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <Field label="City" from={hints.city} error={e.city}><input name="city" className={inputCls} defaultValue={initial.city ?? ""} placeholder="e.g. Bethlehem" required /></Field>
          <Field label="State" from={hints.state} error={e.state}><input name="state" className={inputCls} defaultValue={initial.state ?? ""} placeholder="PA" maxLength={2} required /></Field>
        </div>

        <Field label="Legal form" hint="It's fine if you haven't decided; the advisor will ask." from={hints.legalForm} error={e.legalForm}>
          <select name="legalForm" className={inputCls} defaultValue={initial.legalForm ?? "UNDECIDED"}>
            {LEGAL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </Card>

      {extra}

      <Card className="space-y-3 p-6">
        <h2 className="flex items-center gap-2 font-semibold">
          What is this plan for? <FromChip text={hints.track} />
        </h2>
        <p className="text-sm text-muted">Lenders and investors want different documents, so each track has its own outline.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="cursor-pointer">
            <input type="radio" name="track" value="LENDING" defaultChecked={track === "LENDING"} className="peer sr-only" />
            <span className="block h-full rounded-lg border border-line p-4 peer-checked:border-ink peer-checked:bg-paper">
              <span className="block font-medium">Bank or SBA loan</span>
              <span className="mt-1 block text-sm text-muted">A lender-ready business plan with financial statements, following the SBDC rubric.</span>
            </span>
          </label>
          <label className="cursor-pointer">
            <input type="radio" name="track" value="INVESTOR" defaultChecked={track === "INVESTOR"} className="peer sr-only" />
            <span className="block h-full rounded-lg border border-line p-4 peer-checked:border-ink peer-checked:bg-paper">
              <span className="block font-medium">Equity investors</span>
              <span className="mt-1 block text-sm text-muted">An early-stage client profile (three pages) and a pitch deck, with a five-year forecast and your deal terms.</span>
            </span>
          </label>
        </div>
      </Card>

      {state?.message && <p className="text-sm text-warn">{state.message}</p>}
      <div className="flex items-center justify-end gap-3">
        {finishing && <span className="text-sm text-muted" aria-live="polite">{finishing}</span>}
        <Button type="submit" disabled={busy}>{pending ? "Creating…" : submitLabel}</Button>
      </div>
    </form>
  );
}
