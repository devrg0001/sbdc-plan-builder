"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { checksToShow, compute } from "@/lib/finance/engine";
import { referencedKeys, resolve, type FactLite, type FieldInfo, type Spec } from "@/lib/finance/spec";
import { USE_CATEGORY_LABEL, WEEKS_PER_MONTH, type Outputs, type UseCategory } from "@/lib/finance/types";
import { approveModel, saveModel } from "@/app/(workspace)/plans/[planId]/financials/actions";
import { Badge, Button, Card, cx } from "@/components/ui";
import { CashChart } from "./cash-chart";
import { num, pct, ratio, usd } from "./format";

type Values = Record<string, number | null>;
type Tab = "inputs" | "statements";

const anchor = (key: string) => `f-${key.replace(/\./g, "-")}`;
const newId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 8)}`;

export function FinancialsEditor(props: { planId: string; owner: boolean; version: number; approvedAt: string | null; spec: Spec; facts: FactLite[] }) {
  const { planId, owner } = props;
  const router = useRouter();
  const [spec, setSpec] = useState<Spec>(props.spec);
  const [values, setValues] = useState<Values>({});
  const [text, setText] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>("inputs");
  const [year, setYear] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [pending, start] = useTransition();

  // Facts as they'd be after the unsaved edits; the engine runs right here in the browser.
  const facts = useMemo(() => {
    const m = new Map(props.facts.map((f) => [f.key, f]));
    for (const [k, v] of Object.entries(values)) {
      const f = m.get(k);
      m.set(k, { key: k, label: f?.label ?? k, unit: f?.unit ?? null, prompt: f?.prompt, value: v, status: v === null ? "NEEDED" : "CONFIRMED", source: "OWNER" });
    }
    return m;
  }, [props.facts, values]);
  const resolved = useMemo(() => resolve(spec, facts), [spec, facts]);
  const out = useMemo(() => compute(resolved.assumptions), [resolved]);
  const field = useMemo(() => new Map(resolved.fields.map((f) => [f.key, f])), [resolved]);
  const dirty = Object.keys(values).length > 0 || JSON.stringify(spec) !== JSON.stringify(props.spec);
  const errors = out.checks.filter((c) => c.level === "error");
  const canApprove = owner && !dirty && resolved.missing.length === 0 && errors.length === 0 && !props.approvedAt;

  const setValue = (key: string, raw: string) => {
    setText((t) => ({ ...t, [key]: raw }));
    const s = raw.replace(/[$,%\s]/g, "");
    if (s === "") setValues((v) => ({ ...v, [key]: null }));
    else if (/^-?\d*\.?\d+$/.test(s)) setValues((v) => ({ ...v, [key]: Number(s) }));
  };
  const confirm = (key: string) => {
    const f = field.get(key);
    if (f?.value !== null && f?.value !== undefined) setValues((v) => ({ ...v, [key]: f.value }));
  };

  const save = () =>
    start(async () => {
      setError(null);
      const keys = referencedKeys(spec);
      const payload = { version: props.version, spec, values: Object.fromEntries(Object.entries(values).filter(([k]) => keys.has(k))) };
      const res = await saveModel(planId, payload);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  const approve = () =>
    start(async () => {
      setError(null);
      const res = await approveModel(planId, props.version);
      if (!res.ok) return setError(res.error);
      setApproving(false);
      router.refresh();
    });
  const discard = () => { setSpec(props.spec); setValues({}); setText({}); setError(null); };

  const N = (key: string, opts: { unit?: "USD" | "%" | string | null; decimals?: number; wide?: boolean } = {}) => (
    <NumField key={key} info={field.get(key)} fieldKey={key} text={text[key]} unit={opts.unit} disabled={!owner} wide={opts.wide} onChange={(v) => setValue(key, v)} onConfirm={() => confirm(key)} />
  );
  const edit = (fn: (s: Spec) => Spec) => setSpec((s) => fn(structuredClone(s)));

  return (
    <div className="pb-24">
      <Summary out={out} missing={resolved.missing.length} proposed={resolved.proposed.length} approvedAt={props.approvedAt} dirty={dirty} planId={planId} version={props.version} />
      <Checks out={out} missing={resolved.missing} onJump={() => setTab("inputs")} />

      <div className="mb-5 mt-8 flex items-center gap-1 border-b border-line">
        {(["inputs", "statements"] as Tab[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx("-mb-px border-b-2 px-4 py-2.5 text-sm font-medium", tab === t ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink")}>
            {t === "inputs" ? `Inputs${resolved.missing.length ? ` · ${resolved.missing.length} needed` : ""}` : "Statements"}
          </button>
        ))}
      </div>

      {tab === "inputs" ? (
        <div className="space-y-6">
          <Section title="Startup costs" sub="What the money pays for before opening day. Equipment, build-out and fixtures are depreciated over their useful life.">
            <Table head={["Item", "Category", "Amount", "Life (years)", ""]} widths={["", "w-56", "w-48", "w-40", "w-10"]}>
              {spec.uses.map((u, i) => (
                <tr key={u.id}>
                  <td><LabelInput value={u.label} disabled={!owner} onChange={(v) => edit((s) => { s.uses[i].label = v; return s; })} /></td>
                  <td>
                    <Select value={u.category} disabled={!owner} onChange={(v) => edit((s) => { s.uses[i].category = v as UseCategory; return s; })} options={Object.entries(USE_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
                  </td>
                  <td>{N(u.amount, { unit: "USD" })}</td>
                  <td>{u.category === "fixed_asset" ? N(u.lifeYears, { unit: "yrs" }) : <span className="px-2 text-xs text-muted">—</span>}</td>
                  <td><Remove disabled={!owner} onClick={() => edit((s) => { s.uses.splice(i, 1); return s; })} /></td>
                </tr>
              ))}
              <TotalRow label="Total uses" value={usd(out.sourcesUses.totalUses)} cols={5} at={2} />
            </Table>
            {owner && <AddLine label="Add a cost" onClick={() => edit((s) => { const id = newId("use"); s.uses.push({ id, label: "New item", category: "fixed_asset", amount: `model.uses.${id}.amount`, lifeYears: `model.uses.${id}.life_years` }); return s; })} />}
          </Section>

          <Section title="Funding" sub="Sources must equal uses to the dollar.">
            <Table head={["Loan", "Amount", "Interest rate", "Term (months)", "Monthly payment", ""]} widths={["", "w-48", "w-40", "w-40", "w-32", "w-10"]}>
              {spec.loans.map((l, i) => (
                <tr key={l.id}>
                  <td><LabelInput value={l.label} disabled={!owner} onChange={(v) => edit((s) => { s.loans[i].label = v; return s; })} /></td>
                  <td>{N(l.amount, { unit: "USD" })}</td>
                  <td>{N(l.ratePct, { unit: "%" })}</td>
                  <td>{N(l.termMonths, { unit: "mo" })}</td>
                  <td className="px-2 text-right text-sm tabular-nums">{usd(out.loans[i]?.payment, 2)}</td>
                  <td><Remove disabled={!owner} onClick={() => edit((s) => { s.loans.splice(i, 1); return s; })} /></td>
                </tr>
              ))}
            </Table>
            {owner && spec.loans.length < 5 && <AddLine label="Add a loan" onClick={() => edit((s) => { const id = newId("loan"); s.loans.push({ id, label: "Loan", amount: `model.loans.${id}.amount`, ratePct: `model.loans.${id}.rate_pct`, termMonths: `model.loans.${id}.term_months` }); return s; })} />}
            <div className="mt-4" />
            <Table head={["Owner and other equity", "Amount", ""]} widths={["", "w-48", "w-10"]}>
              {spec.equity.map((e, i) => (
                <tr key={e.id}>
                  <td><LabelInput value={e.label} disabled={!owner} onChange={(v) => edit((s) => { s.equity[i].label = v; return s; })} /></td>
                  <td>{N(e.amount, { unit: "USD" })}</td>
                  <td><Remove disabled={!owner} onClick={() => edit((s) => { s.equity.splice(i, 1); return s; })} /></td>
                </tr>
              ))}
              <TotalRow label="Total sources" value={usd(out.sourcesUses.totalSources)} cols={3} at={1} />
            </Table>
            {owner && <AddLine label="Add equity" onClick={() => edit((s) => { const id = newId("eq"); s.equity.push({ id, label: "Investor cash", amount: `model.equity.${id}.amount` }); return s; })} />}
            <Balance diff={out.sourcesUses.difference} />
          </Section>

          <Section title="Revenue" sub="How many sales, at what average price, and what they cost you. Nothing here is filled in for you.">
            <Table head={["Stream", "Sales counted", "Sales per period", "Average sale", "Cost of goods", "At full volume / month", ""]} widths={["", "w-36", "w-40", "w-44", "w-40", "w-36", "w-10"]}>
              {spec.streams.map((st, i) => {
                const a = resolved.assumptions.streams[i];
                const perMonth = a.volume * (a.per === "day" ? resolved.assumptions.daysOpenPerMonth : a.per === "week" ? WEEKS_PER_MONTH : 1) * a.price;
                return (
                  <tr key={st.id}>
                    <td><LabelInput value={st.label} disabled={!owner} onChange={(v) => edit((s) => { s.streams[i].label = v; return s; })} /></td>
                    <td><Select value={st.per} disabled={!owner} onChange={(v) => edit((s) => { s.streams[i].per = v as "day"; return s; })} options={[{ value: "day", label: "per day open" }, { value: "week", label: "per week" }, { value: "month", label: "per month" }]} /></td>
                    <td>{N(st.volume)}</td>
                    <td>{N(st.price, { unit: "USD", decimals: 2 })}</td>
                    <td>{N(st.cogsPct, { unit: "%" })}</td>
                    <td className="px-2 text-right text-sm tabular-nums">{usd(perMonth)}</td>
                    <td><Remove disabled={!owner} onClick={() => edit((s) => { s.streams.splice(i, 1); return s; })} /></td>
                  </tr>
                );
              })}
            </Table>
            {owner && <AddLine label="Add a revenue stream" onClick={() => edit((s) => { const id = newId("st"); s.streams.push({ id, label: "New stream", per: "month", volume: `model.streams.${id}.volume`, price: `model.streams.${id}.price`, cogsPct: `model.streams.${id}.cogs_pct` }); return s; })} />}
            <Grid>
              <Row label="Days open per month" k={spec.inputs.daysOpenPerMonth} field={field}>{N(spec.inputs.daysOpenPerMonth, { unit: "days" })}</Row>
              <Row label="Sales in month 1, as % of full volume" k={spec.inputs.rampStartPct} field={field}>{N(spec.inputs.rampStartPct, { unit: "%" })}</Row>
              <Row label="Month sales reach full volume" k={spec.inputs.rampMonths} field={field}>{N(spec.inputs.rampMonths, { unit: "month" })}</Row>
              <Row label="Sales growth in year 2" k={spec.inputs.growthY2Pct} field={field}>{N(spec.inputs.growthY2Pct, { unit: "%" })}</Row>
              <Row label="Sales growth in year 3" k={spec.inputs.growthY3Pct} field={field}>{N(spec.inputs.growthY3Pct, { unit: "%" })}</Row>
              {spec.years === 5 && spec.inputs.growthY4Pct && <Row label="Sales growth in year 4" k={spec.inputs.growthY4Pct} field={field}>{N(spec.inputs.growthY4Pct, { unit: "%" })}</Row>}
              {spec.years === 5 && spec.inputs.growthY5Pct && <Row label="Sales growth in year 5" k={spec.inputs.growthY5Pct} field={field}>{N(spec.inputs.growthY5Pct, { unit: "%" })}</Row>}
            </Grid>
          </Section>

          <Section title="Payroll" sub="Wages for staff. Owner pay goes under owner draws below.">
            <Table head={["Staff", "Paid", "People", "Hours / week each", "Wage or salary", "Monthly cost", ""]} widths={["", "w-36", "w-36", "w-40", "w-44", "w-32", "w-10"]}>
              {spec.staff.map((p, i) => (
                <tr key={p.id}>
                  <td><LabelInput value={p.label} disabled={!owner} onChange={(v) => edit((s) => { s.staff[i].label = v; return s; })} /></td>
                  <td><Select value={p.pay} disabled={!owner} onChange={(v) => edit((s) => { s.staff[i].pay = v as "hourly"; return s; })} options={[{ value: "hourly", label: "hourly" }, { value: "monthly", label: "monthly salary" }]} /></td>
                  <td>{N(p.count)}</td>
                  <td>{p.pay === "hourly" ? N(p.hoursPerWeek, { unit: "hrs" }) : <span className="px-2 text-xs text-muted">—</span>}</td>
                  <td>{N(p.rate, { unit: "USD", decimals: 2 })}</td>
                  <td className="px-2 text-right text-sm tabular-nums">{usd(out.monthly.payrollByLine[p.id]?.[0])}</td>
                  <td><Remove disabled={!owner} onClick={() => edit((s) => { s.staff.splice(i, 1); return s; })} /></td>
                </tr>
              ))}
            </Table>
            {owner && <AddLine label="Add staff" onClick={() => edit((s) => { const id = newId("staff"); s.staff.push({ id, label: "New role", pay: "hourly", count: `model.staff.${id}.count`, hoursPerWeek: `model.staff.${id}.hours`, rate: `model.staff.${id}.rate` }); return s; })} />}
            <Grid>
              <Row label="Employer payroll taxes, % of wages" k={spec.inputs.payrollTaxPct} field={field}>{N(spec.inputs.payrollTaxPct, { unit: "%" })}</Row>
              <Row label="Yearly raises (optional)" k={spec.inputs.wageGrowthPct} field={field}>{N(spec.inputs.wageGrowthPct, { unit: "%" })}</Row>
            </Grid>
          </Section>

          <Section title="Operating expenses" sub="Monthly costs of running the business. Suggested lines are blank until you fill them in; enter 0 or remove a line that doesn't apply.">
            <Table head={["Expense", "Basis", "Amount", "Yearly increase", ""]} widths={["", "w-36", "w-48", "w-40", "w-10"]}>
              {spec.expenses.map((e, i) => (
                <tr key={e.id}>
                  <td><LabelInput value={e.label} disabled={!owner} onChange={(v) => edit((s) => { s.expenses[i].label = v; return s; })} /></td>
                  <td><Select value={e.kind} disabled={!owner} onChange={(v) => edit((s) => { s.expenses[i].kind = v as "monthly"; return s; })} options={[{ value: "monthly", label: "per month" }, { value: "pct_revenue", label: "% of sales" }]} /></td>
                  <td>{N(e.amount, { unit: e.kind === "pct_revenue" ? "%" : "USD" })}</td>
                  <td>{e.kind === "monthly" ? N(e.escalationPct, { unit: "%" }) : <span className="px-2 text-xs text-muted">—</span>}</td>
                  <td><Remove disabled={!owner} onClick={() => edit((s) => { s.expenses.splice(i, 1); return s; })} /></td>
                </tr>
              ))}
              <TotalRow label="Month 1 total" value={usd(out.monthly.expenses[0])} cols={5} at={2} />
            </Table>
            {owner && <AddLine label="Add an expense" onClick={() => edit((s) => { const id = newId("exp"); s.expenses.push({ id, label: "New expense", kind: "monthly", amount: `model.expenses.${id}.amount`, escalationPct: `model.expenses.${id}.escalation_pct` }); return s; })} />}
          </Section>

          <Section title="Owners and taxes">
            <Grid>
              <Row label="Owner draws per month, all owners together" k={spec.inputs.ownerDrawsMonthly} field={field}>{N(spec.inputs.ownerDrawsMonthly, { unit: "USD" })}</Row>
              <Row label="Business income tax rate" k={spec.inputs.taxRatePct} field={field}>{N(spec.inputs.taxRatePct, { unit: "%" })}</Row>
            </Grid>
          </Section>
        </div>
      ) : (
        <Statements out={out} year={year} setYear={setYear} labels={{ streams: spec.streams, staff: spec.staff, expenses: spec.expenses }} />
      )}

      {owner && (dirty || canApprove || error) && (
        <div className="sticky bottom-0 z-10 -mx-6 mt-8 border-t border-line bg-surface/95 py-3 pl-6 pr-16 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3">
            {error && <p className="text-sm text-warn">{error}</p>}
            {dirty ? (
              <>
                <p className="text-sm text-ink-soft">Unsaved changes. The figures above already include them.</p>
                <div className="ml-auto flex gap-2">
                  <Button variant="ghost" onClick={discard} disabled={pending}>Discard</Button>
                  <Button onClick={save} disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
                </div>
              </>
            ) : canApprove ? (
              <>
                <p className="text-sm text-ink-soft">Every input is filled in. Approve the projections to mark the financial items in your plan as done.</p>
                <Button className="ml-auto" onClick={() => setApproving(true)} disabled={pending}>Approve projections…</Button>
              </>
            ) : null}
          </div>
          {approving && (
            <div className="mt-3 rounded-lg border border-line bg-paper/60 p-4 text-sm">
              {resolved.proposed.length > 0 ? (
                <>
                  <p className="font-medium">Approving also accepts these defaults:</p>
                  <ul className="mt-2 space-y-1 text-ink-soft">
                    {resolved.proposed.map((p) => <li key={p.key}>• {p.label}: <span className="font-medium tabular-nums">{fmtField(p)}</span></li>)}
                  </ul>
                </>
              ) : (
                <p>All inputs are confirmed.</p>
              )}
              <div className="mt-3 flex gap-2">
                <Button onClick={approve} disabled={pending}>{pending ? "Approving…" : "Approve"}</Button>
                <Button variant="ghost" onClick={() => setApproving(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function fmtField(f: FieldInfo) {
  return f.unit === "USD" ? usd(f.value, 2) : f.unit === "%" ? `${num(f.value, 2)}%` : `${num(f.value, 2)} ${f.unit ?? ""}`.trim();
}

// ——— Top of page ———

function Summary({ out, missing, proposed, approvedAt, dirty, planId, version }: { out: Outputs; missing: number; proposed: number; approvedAt: string | null; dirty: boolean; planId: string; version: number }) {
  const y1 = out.annual[0];
  const status = missing ? <Badge tone="warn">{missing} input{missing > 1 ? "s" : ""} needed</Badge> : approvedAt && !dirty ? <Badge tone="ok">Approved</Badge> : proposed ? <Badge tone="accent">{proposed} default{proposed > 1 ? "s" : ""} to confirm</Badge> : <Badge tone="accent">Ready to approve</Badge>;
  return (
    <>
      <div className="-mt-4 mb-5 flex flex-wrap items-center gap-3">
        {status}
        <span className="text-xs text-muted">Version {version}{dirty ? " · unsaved changes" : ""}</span>
        <a href={`/api/plans/${planId}/financials/xlsx`} className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium hover:bg-paper">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M8 2v8m0 0L5 7m3 3 3-3M3 13h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Download Excel
        </a>
      </div>
      {missing > 0 && (
        <p className="mb-4 rounded-lg bg-warn-soft px-4 py-2.5 text-sm text-warn">
          Projections are partial: {missing} input{missing > 1 ? "s are" : " is"} still blank and counted as $0. Fill them in below; the figures update as you type.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Tile label="Total project cost" value={usd(out.sourcesUses.totalUses)} note={Math.abs(out.sourcesUses.difference) < 0.5 ? "Sources = uses ✓" : `${usd(Math.abs(out.sourcesUses.difference))} ${out.sourcesUses.difference > 0 ? "unassigned" : "short"}`} warn={Math.abs(out.sourcesUses.difference) >= 0.5} />
        <Tile label="Year 1 revenue" value={usd(y1.revenue)} note={`Year ${out.annual.length}: ${usd(out.annual[out.annual.length - 1].revenue)}`} />
        <Tile label="Year 1 net income" value={usd(y1.netIncome)} note={`Year ${out.annual.length}: ${usd(out.annual[out.annual.length - 1].netIncome)}`} warn={y1.netIncome < 0} />
        <Tile label="Lowest cash" value={usd(out.stats.lowestCash)} note={`Month ${out.stats.lowestCashMonth}`} warn={out.stats.lowestCash < 0} />
        <Tile label="DSCR, year 1" value={ratio(out.dscr[0])} note="Lenders often want ≥ 1.25×" warn={out.dscr[0] !== null && out.dscr[0] < 1.25} />
        <Tile label="Break-even sales" value={out.breakEven.revenueMonthly === null ? "—" : usd(out.breakEven.revenueMonthly)} note={out.breakEven.revenuePerDay ? `per month · ${usd(out.breakEven.revenuePerDay)}/day` : "per month"} />
      </div>
    </>
  );
}

function Tile({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <Card className="px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx("mt-1 text-xl font-semibold tabular-nums tracking-tight", warn && "text-warn")}>{value}</p>
      {note && <p className={cx("mt-0.5 text-[11px]", warn ? "text-warn" : "text-muted")}>{note}</p>}
    </Card>
  );
}

function Checks({ out, missing, onJump }: { out: Outputs; missing: FieldInfo[]; onJump: () => void }) {
  const checks = checksToShow(out.checks, missing.length);
  if (!checks.length && !missing.length) return null;
  const icon = { error: "▲", warn: "●", info: "○" } as const;
  const tone = { error: "text-warn font-medium", warn: "text-warn", info: "text-ink-soft" } as const;
  return (
    <Card className="mt-4 px-5 py-4">
      <p className="text-sm font-semibold">Things to look at</p>
      <ul className="mt-2 space-y-1.5 text-sm">
        {checks.map((c) => (
          <li key={c.id} className={cx("flex gap-2", tone[c.level])}>
            <span aria-hidden className="w-3 shrink-0 text-center text-xs leading-5">{icon[c.level]}</span>
            <span><span className="sr-only">{c.level}: </span>{c.message}</span>
          </li>
        ))}
        {missing.length > 0 && (
          <li className="flex gap-2 text-ink-soft">
            <span aria-hidden className="w-3 shrink-0 text-center text-xs leading-5">○</span>
            <span>
              Still needed:{" "}
              {missing.slice(0, 8).map((m, i) => (
                <span key={m.key}>
                  {i > 0 && ", "}
                  <a href={`#${anchor(m.key)}`} onClick={onJump} className="underline decoration-line underline-offset-2 hover:text-ink">{m.label}</a>
                </span>
              ))}
              {missing.length > 8 && ` and ${missing.length - 8} more`}. Cash, coverage and break-even checks run once these are in.
            </span>
          </li>
        )}
      </ul>
    </Card>
  );
}

// ——— Inputs building blocks ———

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Card className="px-5 py-5">
      <h2 className="text-base font-semibold">{title}</h2>
      {sub && <p className="mt-0.5 text-sm text-muted">{sub}</p>}
      <div className="mt-4">{children}</div>
    </Card>
  );
}

function Table({ head, widths, children }: { head: string[]; widths: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-separate border-spacing-y-1 text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            {head.map((h, i) => <th key={i} className={cx("px-2 pb-1 font-medium", widths[i], i > 0 && "text-right")}>{h}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function TotalRow({ label, value, cols, at }: { label: string; value: string; cols: number; at: number }) {
  return (
    <tr className="font-semibold">
      {Array.from({ length: cols }, (_, i) => (
        <td key={i} className={cx("border-t border-line px-2 pt-2", i > 0 && "text-right tabular-nums")}>{i === 0 ? label : i === at ? value : null}</td>
      ))}
    </tr>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="mt-4 grid gap-x-8 gap-y-3 border-t border-line pt-4 md:grid-cols-2">{children}</div>;
}

function Row({ label, k, field, children }: { label: string; k: string; field: Map<string, FieldInfo>; children: ReactNode }) {
  const f = field.get(k);
  const showNote = f?.note && (f.state === "proposed" || f.state === "document" || f.state === "confirmed");
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={anchor(k)} className="text-sm text-ink-soft">{label}</label>
        <div className="w-52 shrink-0">{children}</div>
      </div>
      {showNote && <p className="mt-1 text-xs leading-5 text-muted">{f!.note}</p>}
    </div>
  );
}

function NumField({ info, fieldKey, text, unit, disabled, wide, onChange, onConfirm }: { info?: FieldInfo; fieldKey: string; text?: string; unit?: string | null; disabled?: boolean; wide?: boolean; onChange: (v: string) => void; onConfirm: () => void }) {
  const state = info?.state ?? "missing";
  const shown = text ?? (info?.value === null || info?.value === undefined ? "" : String(info.value));
  const prefix = unit === "USD" ? "$" : null;
  const suffix = unit && unit !== "USD" ? unit : null;
  return (
    <div className={cx("flex items-center justify-end gap-1.5", wide && "w-full")}>
      <span className="flex w-[54px] shrink-0 justify-end">
        {state === "proposed" && !disabled && (
          <button type="button" onClick={onConfirm} title={info?.note ?? "A default or derived value. Confirm it or type your own."} className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-[#7a520c] hover:bg-[#f6e3bb]">
            Confirm
          </button>
        )}
        {state === "proposed" && disabled && <span title={info?.note ?? ""} className="text-[10px] font-medium text-[#7a520c]">default</span>}
        {state === "document" && <span title="Read from an uploaded document" className="rounded-full bg-ok-soft px-1.5 py-0.5 text-[10px] font-medium text-ok">doc</span>}
      </span>
      <div className={cx("flex h-8 w-full min-w-0 items-center rounded-md border bg-surface px-2 focus-within:border-ink", state === "missing" ? "border-warn/60 bg-warn-soft/40" : state === "proposed" ? "border-accent/50" : "border-line")}>
        {prefix && <span className="mr-0.5 text-xs text-muted">{prefix}</span>}
        <input
          id={anchor(fieldKey)}
          inputMode="decimal"
          value={shown}
          disabled={disabled}
          placeholder={state === "missing" ? "needed" : state === "optional" ? "0" : ""}
          onChange={(e) => onChange(e.target.value)}
          title={info?.label}
          aria-label={info?.label}
          className="w-full min-w-0 bg-transparent text-right text-sm tabular-nums outline-none placeholder:text-warn/70 disabled:text-ink"
        />
        {suffix && <span className="ml-1 shrink-0 text-xs text-muted">{suffix}</span>}
      </div>
    </div>
  );
}

function LabelInput({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (v: string) => void }) {
  return <input value={value} title={value} disabled={disabled} maxLength={120} onChange={(e) => onChange(e.target.value)} className="h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-sm hover:border-line focus:border-ink focus:bg-surface focus:outline-none disabled:hover:border-transparent" />;
}

function Select({ value, options, disabled, onChange }: { value: string; options: { value: string; label: string }[]; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="h-8 w-full rounded-md border border-line bg-surface px-2 text-right text-sm disabled:border-transparent disabled:bg-transparent disabled:appearance-none">
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

function Remove({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <button type="button" onClick={onClick} aria-label="Remove line" title="Remove line" className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-ink">
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
    </button>
  );
}

function AddLine({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="mt-2 px-2 text-sm font-medium text-ink-soft hover:text-ink">+ {label}</button>;
}

function Balance({ diff }: { diff: number }) {
  if (Math.abs(diff) < 0.5) return <p className="mt-3 text-sm font-medium text-ok">✓ Sources equal uses.</p>;
  return (
    <p className="mt-3 text-sm text-warn">
      {diff > 0 ? `${usd(diff)} of the funding isn't assigned to a use yet (it's counted as opening cash). Add it as working capital or another cost.` : `Uses are ${usd(-diff)} more than sources: a funding gap.`}
    </p>
  );
}

// ——— Statements ———

function Statements({ out, year, setYear, labels }: { out: Outputs; year: number; setYear: (y: number) => void; labels: { streams: Spec["streams"]; staff: Spec["staff"]; expenses: Spec["expenses"] } }) {
  const o = out.opening;
  const months = Array.from({ length: 12 }, (_, i) => (year - 1) * 12 + i);
  const y = out.annual[year - 1];
  type R = { label: string; series: number[]; total?: number; strong?: boolean; indent?: boolean; muted?: boolean };
  const rows: (R | "gap")[] = [
    ...labels.streams.map((s) => ({ label: s.label, series: out.monthly.revenueByStream[s.id], indent: true })),
    { label: "Revenue", series: out.monthly.revenue, strong: true },
    { label: "Cost of goods sold", series: out.monthly.cogs },
    { label: "Gross profit", series: out.monthly.grossProfit, strong: true },
    "gap",
    { label: "Wages", series: out.monthly.payroll },
    { label: "Payroll taxes", series: out.monthly.payrollTax },
    ...labels.expenses.map((e) => ({ label: e.label, series: out.monthly.expenseByLine[e.id], indent: true, muted: true })),
    { label: "Operating expenses", series: out.monthly.expenses },
    { label: "Depreciation", series: out.monthly.depreciation },
    { label: "Interest", series: out.monthly.interest },
    { label: "Income tax", series: out.monthly.incomeTax },
    { label: "Net income", series: out.monthly.netIncome, strong: true },
    "gap",
    { label: "Add back depreciation", series: out.monthly.depreciation, indent: true },
    { label: "Loan principal", series: out.monthly.principal.map((v) => -v), indent: true },
    { label: "Owner draws", series: out.monthly.ownerDraws.map((v) => -v), indent: true },
    { label: "Net cash flow", series: out.monthly.netCashFlow },
    { label: "Ending cash", series: out.monthly.endingCash, strong: true, total: out.monthly.endingCash[year * 12 - 1] },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="px-5 py-5">
          <h2 className="text-base font-semibold">Sources and uses of funds</h2>
          <Statement rows={[
            ["Sources", null, "head"],
            ...out.sourcesUses.sources.map((s) => [s.label, s.amount] as Line),
            ["Total sources", out.sourcesUses.totalSources, "total"],
            ["Uses", null, "head"],
            ...out.sourcesUses.uses.map((u) => [u.label, u.amount] as Line),
            ["Total uses", out.sourcesUses.totalUses, "total"],
          ]} />
        </Card>
        <Card className="px-5 py-5">
          <h2 className="text-base font-semibold">Opening-day balance sheet</h2>
          <Statement rows={[
            ["Assets", null, "head"],
            ["Cash", o.cash], ["Inventory", o.inventory], ["Deposits", o.deposits], ["Equipment, build-out and fixtures", o.fixedAssets],
            ["Total assets", o.totalAssets, "total"],
            ["Liabilities and equity", null, "head"],
            ["Loans payable", o.loans], ["Owner contributions", o.ownerEquity], ["Less: pre-opening expenses", -o.preopeningExpensed],
            ["Total liabilities and equity", o.totalLiabilitiesEquity, "total"],
          ]} />
        </Card>
      </div>

      <Card className="px-5 py-5">
        <h2 className="text-base font-semibold">{out.annual.length === 5 ? "Five" : "Three"}-year summary</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm tabular-nums">
            <thead><tr className="text-xs text-muted"><th />{out.annual.map((a) => <th key={a.year} className="px-3 py-1 text-right font-medium">Year {a.year}</th>)}</tr></thead>
            <tbody>
              {([
                ["Revenue", "revenue"], ["Gross profit", "grossProfit"], ["Wages and payroll taxes", null], ["Operating expenses", "expenses"], ["Depreciation", "depreciation"], ["Interest", "interest"], ["Net income", "netIncome"], ["Owner draws", "ownerDraws"], ["Loan principal", "principal"], ["Ending cash", "endingCash"],
              ] as [string, keyof Outputs["annual"][number] | null][]).map(([label, k]) => (
                <tr key={label} className={cx(["Net income", "Ending cash", "Gross profit"].includes(label) && "font-semibold")}>
                  <td className="py-1 pr-3">{label}</td>
                  {out.annual.map((a) => <td key={a.year} className="px-3 py-1 text-right">{usd(k ? (a[k] as number) : a.payroll + a.payrollTax)}</td>)}
                </tr>
              ))}
              <tr className="border-t border-line font-semibold">
                <td className="py-1.5 pr-3">Debt service coverage (DSCR)</td>
                {out.dscr.map((d, i) => <td key={i} className={cx("px-3 py-1.5 text-right", d !== null && d < 1.25 && "text-warn")}>{ratio(d)}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">DSCR = (net income + depreciation + interest − owner draws) ÷ loan payments. Many lenders look for at least 1.25×.</p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="px-5 py-5 lg:col-span-2">
          <CashChart values={out.monthly.endingCash} />
        </Card>
        <Card className="px-5 py-5">
          <h2 className="text-base font-semibold">Break-even</h2>
          <dl className="mt-3 space-y-2 text-sm">
            <Kv k="Gross margin, year 1" v={pct(out.breakEven.grossMarginPct)} />
            <Kv k="Fixed costs per month" v={usd(out.breakEven.fixedCostsMonthly)} />
            <Kv k="Break-even sales per month" v={out.breakEven.revenueMonthly === null ? "none" : usd(out.breakEven.revenueMonthly)} strong />
            <Kv k="… per day open" v={out.breakEven.revenuePerDay === null ? "—" : usd(out.breakEven.revenuePerDay)} />
            <Kv k="Sales to cover all cash needs" v={out.breakEven.cashRevenueMonthly === null ? "none" : usd(out.breakEven.cashRevenueMonthly)} />
          </dl>
          <p className="mt-3 text-xs leading-5 text-muted">Cash needs add loan principal and owner draws and leave out depreciation.</p>
        </Card>
      </div>

      <Card className="px-5 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Monthly income and cash flow</h2>
          <div className="flex rounded-lg border border-line p-0.5 text-sm">
            {out.annual.map(({ year: yr }) => (
              <button key={yr} onClick={() => setYear(yr)} className={cx("rounded-md px-3 py-1", year === yr ? "bg-ink text-white" : "text-ink-soft hover:text-ink")}>Year {yr}</button>
            ))}
          </div>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[980px] text-xs tabular-nums">
            <thead>
              <tr className="text-muted">
                <th className="sticky left-0 bg-surface py-1.5 pr-3 text-left font-medium" />
                {months.map((m) => <th key={m} className="px-1.5 py-1.5 text-right font-medium">M{m + 1}</th>)}
                <th className="px-2 py-1.5 text-right font-semibold text-ink">Year {year}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) =>
                r === "gap" ? (
                  <tr key={i}><td colSpan={14} className="h-2" /></tr>
                ) : (
                  <tr key={i} className={cx(r.strong && "font-semibold", r.muted && "text-muted")}>
                    <td className={cx("sticky left-0 whitespace-nowrap bg-surface py-1 pr-3", r.indent && "pl-3")}>{r.label}</td>
                    {months.map((m) => <td key={m} className={cx("px-1.5 py-1 text-right", r.series[m] < -0.5 && r.label === "Ending cash" && "text-warn")}>{usd(r.series[m])}</td>)}
                    <td className="bg-paper/60 px-2 py-1 text-right font-semibold">{usd(r.total ?? months.reduce((t, m) => t + r.series[m], 0))}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">Year {year}: revenue {usd(y.revenue)}, net income {usd(y.netIncome)}, ending cash {usd(y.endingCash)}.</p>
      </Card>
    </div>
  );
}

type Line = [string, number | null, ("head" | "total")?];
function Statement({ rows }: { rows: Line[] }) {
  return (
    <table className="mt-3 w-full text-sm tabular-nums">
      <tbody>
        {rows.map(([label, v, kind], i) =>
          kind === "head" ? (
            <tr key={i}><td colSpan={2} className="pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted first:pt-0">{label}</td></tr>
          ) : (
            <tr key={i} className={cx(kind === "total" && "font-semibold")}>
              <td className={cx("py-1 pr-3", kind === "total" ? "border-t border-line" : "pl-2")}>{label}</td>
              <td className={cx("py-1 text-right", kind === "total" && "border-t border-line")}>{usd(v)}</td>
            </tr>
          ),
        )}
      </tbody>
    </table>
  );
}

function Kv({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-soft">{k}</dt>
      <dd className={cx("tabular-nums", strong && "font-semibold")}>{v}</dd>
    </div>
  );
}
