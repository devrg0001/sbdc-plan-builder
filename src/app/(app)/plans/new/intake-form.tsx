"use client";

import { useActionState, useState, useTransition } from "react";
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

const input = "h-11 w-full rounded-lg border border-line bg-surface px-3 text-sm outline-none placeholder:text-missing focus:border-ink focus:ring-2 focus:ring-ink/10";

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string[]; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-muted">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-warn">{error[0]}</span>}
    </label>
  );
}

export function IntakeForm() {
  const [state, action, pending] = useActionState(createPlan, undefined);
  const [industry, setIndustry] = useState("");
  const [naics, setNaics] = useState({ code: "", title: "" });
  const [sugg, setSugg] = useState<NaicsResult | null>(null);
  const [suggesting, startSuggest] = useTransition();
  const e = state?.errors ?? {};

  return (
    <form action={action} className="space-y-6">
      <Card className="space-y-5 p-6">
        <h2 className="font-semibold">About the business</h2>
        <Field label="Business name" hint="As it will appear on the plan." error={e.name}>
          <input name="name" className={input} placeholder="e.g. Harbor Light Coffee Roasters" required />
        </Field>

        <fieldset>
          <legend className="mb-2 text-sm font-medium">Stage</legend>
          <div className="grid gap-2 sm:grid-cols-5">
            {STAGES.map(([v, l, d], i) => (
              <label key={v} className="cursor-pointer">
                <input type="radio" name="stage" value={v} defaultChecked={i === 1} className="peer sr-only" />
                <span className="block h-full rounded-lg border border-line p-3 text-sm peer-checked:border-ink peer-checked:bg-paper peer-focus-visible:ring-2 peer-focus-visible:ring-ink/20">
                  <span className="block font-medium">{l}</span>
                  <span className="block text-xs text-muted">{d}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="What does the business do?" hint="One sentence is enough." error={e.industry}>
          <input name="industry" className={input} value={industry} onChange={(ev) => setIndustry(ev.target.value)} placeholder="e.g. Coffee shop with a small-batch roastery and wholesale to local cafés" required />
        </Field>

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="NAICS industry code (optional)" hint="Used to look up industry data. We can suggest one." error={e.naicsCode}>
            <input name="naicsCode" className={input} inputMode="numeric" maxLength={6} value={naics.code} onChange={(ev) => setNaics({ code: ev.target.value, title: "" })} placeholder="6 digits" />
          </Field>
          <Button type="button" variant="secondary" disabled={suggesting || industry.trim().length < 3} onClick={() => startSuggest(async () => setSugg(await suggestNaics(industry)))}>
            {suggesting ? "Suggesting…" : "Suggest a code"}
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
          <Field label="City" error={e.city}><input name="city" className={input} placeholder="e.g. Bethlehem" required /></Field>
          <Field label="State" error={e.state}><input name="state" className={input} placeholder="PA" maxLength={2} required /></Field>
        </div>

        <Field label="Legal form" hint="It's fine if you haven't decided; the advisor will ask." error={e.legalForm}>
          <select name="legalForm" className={input} defaultValue="UNDECIDED">
            {LEGAL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      </Card>

      <Card className="space-y-3 p-6">
        <h2 className="font-semibold">What is this plan for?</h2>
        <p className="text-sm text-muted">Lenders and investors want different documents, so each track has its own outline. You can add the other one later.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="cursor-pointer">
            <input type="radio" name="track" value="LENDING" defaultChecked className="peer sr-only" />
            <span className="block h-full rounded-lg border border-line p-4 peer-checked:border-ink peer-checked:bg-paper">
              <span className="block font-medium">Bank or SBA loan</span>
              <span className="mt-1 block text-sm text-muted">A lender-ready business plan with financial statements, following the SBDC rubric.</span>
            </span>
          </label>
          <label className="cursor-not-allowed opacity-60">
            <input type="radio" name="track" value="INVESTOR" disabled className="peer sr-only" />
            <span className="block h-full rounded-lg border border-dashed border-line p-4">
              <span className="block font-medium">Investors <span className="ml-1 text-xs font-normal text-muted">(coming later)</span></span>
              <span className="mt-1 block text-sm text-muted">An early-stage client profile and pitch deck.</span>
            </span>
          </label>
        </div>
      </Card>

      {state?.message && <p className="text-sm text-warn">{state.message}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create plan and meet your advisor"}</Button>
      </div>
    </form>
  );
}
