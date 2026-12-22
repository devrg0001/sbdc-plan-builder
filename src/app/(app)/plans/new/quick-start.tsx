"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, cx } from "@/components/ui";
import { appendPhrase, MicButton, MicIcon, useDictation, VOICE_NOTICE } from "@/components/dictation";
import { stageFromStart, type Detail, type DetailDecision } from "@/lib/quickstart-shared";
import type { QuickStartResponse } from "@/app/api/quickstart/route";
import { IntakeForm, inputCls, type FieldHints, type IntakeInitial } from "./intake-form";

type Phase = { step: "start" } | { step: "reading" } | { step: "review"; result: QuickStartResponse | null };

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.csv";
const MAX_FILES = 5;

export function QuickStart({ advisorReady }: { advisorReady: boolean }) {
  const [phase, setPhase] = useState<Phase>(advisorReady ? { step: "start" } : { step: "review", result: null });
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [lookup, setLookup] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function read() {
    if (dict.listening) dict.stop();
    setError(null);
    setPhase({ step: "reading" });
    const fd = new FormData();
    fd.set("text", text);
    fd.set("name", name);
    fd.set("lookup", lookup ? "1" : "0");
    files.forEach((f) => fd.append("files", f));
    try {
      const res = await fetch("/api/quickstart", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({ error: "Something went wrong." }));
      if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
      setPhase({ step: "review", result: body as QuickStartResponse });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setPhase({ step: "start" });
    }
  }

  const dict = useDictation(useCallback((phrase: string) => setText((t) => appendPhrase(t, phrase)), []));

  if (phase.step === "reading") return <Reading lookup={lookup && (!!name.trim() || !!text.trim() || files.length > 0)} name={name.trim()} hasFiles={files.length > 0} />;
  if (phase.step === "review") return <Review result={phase.result} intro={text.trim()} files={files} onBack={advisorReady ? () => setPhase({ step: "start" }) : undefined} />;

  const ready = !!(text.trim() || name.trim() || files.length);
  return (
    <div className="space-y-5">
      <Card className="overflow-hidden p-0">
        <div className="p-6 sm:p-7">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-ink">Business name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Harbor Light Coffee Roasters" />
          </label>

          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-ink">Tell us about it</span>
              {dict.supported && <span className="text-xs text-muted">Type, or press the mic and just talk</span>}
            </div>
            <div className={cx("rounded-xl border bg-surface transition-shadow", dict.listening ? "border-danger/50 shadow-[0_0_0_3px_rgba(162,58,42,0.10)]" : "border-line focus-within:border-ink focus-within:ring-2 focus-within:ring-ink/10")}>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={7}
                className="block w-full resize-y rounded-xl bg-transparent px-4 py-3 text-[15px] leading-relaxed outline-none placeholder:text-missing focus-visible:shadow-none"
                placeholder={"What the business does, where it is, how long it's been going, who your customers are, what you need the plan for (a bank loan? investors?) and anything else on your mind. Rambling is fine; we'll pick out the details."}
              />
              {dict.listening && (
                <p className="flex items-center gap-2 border-t border-line-soft px-4 py-2 text-sm text-danger" aria-live="polite">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-danger" />
                  Listening… <span className="truncate text-muted">{dict.interim || "go ahead, take your time"}</span>
                </p>
              )}
            </div>
            {dict.supported ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <MicButton size="lg" listening={dict.listening} onClick={dict.listening ? dict.stop : dict.start} label={dict.listening ? "Stop talking" : text ? "Keep talking" : "Talk it through"} />
                <p className="max-w-md text-xs text-muted">{dict.error ?? VOICE_NOTICE}</p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-muted">Voice input isn&apos;t available in this browser. Chrome, Edge and Safari support it.</p>
            )}
          </div>
        </div>

        <Dropzone files={files} setFiles={setFiles} />
      </Card>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface p-4">
        <input type="checkbox" checked={lookup} onChange={(e) => setLookup(e.target.checked)} className="mt-0.5 h-4 w-4" />
        <span>
          <span className="block text-sm font-medium">Look the business up online</span>
          <span className="mt-0.5 block text-xs text-muted">We search the web for the business name and town only, never your name or anything you upload. You check everything we find before it goes into the plan.</span>
        </span>
      </label>

      {error && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setPhase({ step: "review", result: null })} className="text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline">
          Skip this and fill in a form
        </button>
        <Button onClick={read} disabled={!ready} className="h-11 px-5">
          Read this{lookup ? " and look us up" : ""}
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Button>
      </div>
    </div>
  );
}

function Dropzone({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const add = (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    setFiles(next.slice(0, MAX_FILES));
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files);
      }}
      className={cx("border-t border-line px-6 py-5 sm:px-7", over ? "bg-accent-soft/60" : "bg-paper/60")}
    >
      <input ref={inputRef} type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => add(e.target.files)} />
      <div className="flex flex-wrap items-center gap-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-surface text-ink-soft ring-1 ring-line">
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M10 13V4M6.5 7.5 10 4l3.5 3.5M4 13v2.5h12V13" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Or drop in files you already have</p>
          <p className="text-xs text-muted">An old plan, a one-pager, financial statements, a lease. PDF, photos, Word, Excel or CSV, up to {MAX_FILES}. They&apos;re stored encrypted with your plan.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()} disabled={files.length >= MAX_FILES}>Choose files</Button>
      </div>
      {files.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.name + f.size} className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-3 pr-1 text-xs">
              <span className="max-w-[220px] truncate font-medium">{f.name}</span>
              <span className="text-muted">{f.size > 1e6 ? `${(f.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1e3))} KB`}</span>
              <button type="button" onClick={() => setFiles(files.filter((x) => x !== f))} className="flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink" aria-label={`Remove ${f.name}`}>×</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Reading({ lookup, name, hasFiles }: { lookup: boolean; name: string; hasFiles: boolean }) {
  const steps = [
    "Reading what you told us",
    ...(hasFiles ? ["Reading your files"] : []),
    ...(lookup ? [`Searching the web for ${name || "your business"}`] : []),
    "Suggesting an industry code",
  ];
  const [at, setAt] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setAt((i) => Math.min(i + 1, steps.length - 1)), 4500);
    return () => clearInterval(t);
  }, [steps.length]);
  return (
    <Card className="mx-auto max-w-lg p-8 text-center">
      <div className="mx-auto h-10 w-10 animate-spin rounded-full border-[3px] border-line border-t-accent" aria-hidden />
      <p className="font-display mt-5 text-2xl font-medium">Getting things ready</p>
      <p className="mt-1 text-sm text-muted">This usually takes under a minute.</p>
      <ul className="mx-auto mt-6 max-w-xs space-y-2.5 text-left text-sm" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s} className={cx("flex items-center gap-2.5", i > at && "text-missing")}>
            {i < at ? (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ok-soft text-ok">✓</span>
            ) : i === at ? (
              <span className="flex h-5 w-5 items-center justify-center"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" /></span>
            ) : (
              <span className="flex h-5 w-5 items-center justify-center"><span className="h-1.5 w-1.5 rounded-full bg-line" /></span>
            )}
            {s}
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface Row extends Detail {
  id: string;
  decision: DetailDecision;
  edited: boolean;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Review({ result, intro, files, onBack }: { result: QuickStartResponse | null; intro: string; files: File[]; onBack?: () => void }) {
  const r = result;
  const web = r?.lookup;
  const [notMine, setNotMine] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => {
    if (!r) return [];
    // What the owner said wins over a file, and a file over the web, for the same detail.
    const all = [...r.details, ...(web?.details ?? [])];
    const out: Row[] = [];
    for (const d of all) {
      if (out.some((x) => x.key === d.key)) continue;
      out.push({ ...d, id: `${d.source}-${d.key}`, decision: d.source === "OWNER" ? "confirmed" : "later", edited: false });
    }
    return out;
  });
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);

  const b = r?.basics;
  const webWhat = !notMine && web?.whatItDoes ? web.whatItDoes.value : null;
  const start = rows.find((x) => x.key === "business.start_date" && x.decision !== "wrong")?.value;
  const initial: IntakeInitial = {
    name: b?.name,
    city: b?.city,
    state: b?.state,
    industry: b?.what_it_does ?? webWhat,
    stage: b?.stage ?? stageFromStart(start),
    legalForm: b?.legal_form,
    track: b?.track,
  };
  const said = intro ? "From what you told us" : "From your files";
  const hints: FieldHints = {
    name: b?.name ? said : undefined,
    city: b?.city ? said : undefined,
    state: b?.state ? said : undefined,
    industry: b?.what_it_does ? said : webWhat ? "From the web: check it" : undefined,
    stage: b?.stage ? said : initial.stage ? "Suggested" : undefined,
    legalForm: b?.legal_form ? said : undefined,
    track: b?.track ? said : undefined,
  };

  const visible = rows.filter((x) => !(notMine && x.source === "RESEARCH"));
  const payload = useMemo(
    () =>
      JSON.stringify(
        rows.map((x) => ({
          key: x.key,
          value: x.value,
          source: x.source,
          decision: notMine && x.source === "RESEARCH" ? "wrong" : x.decision,
          edited: x.edited,
          page: x.pages?.[0] ?? null,
        })),
      ),
    [rows, notMine],
  );
  const set = (id: string, patch: Partial<Row>) => setRows((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const onCreated = useCallback(
    async (planId: string) => {
      const errs: string[] = [];
      for (const f of files) {
        const fd = new FormData();
        fd.set("file", f);
        const res = await fetch(`/api/plans/${planId}/documents`, { method: "POST", body: fd }).catch(() => null);
        if (!res?.ok) errs.push(`${f.name}: ${(await res?.json().catch(() => null))?.error ?? "upload failed"}`);
      }
      setUploadErrors(errs);
    },
    [files],
  );

  const banner = !r ? null : web ? (
    notMine ? (
      <Banner tone="muted" title="Got it, we've set aside what we found online.">
        Nothing from the web will go into your plan. <button type="button" className="font-medium underline underline-offset-2" onClick={() => setNotMine(false)}>Undo</button>
      </Banner>
    ) : web.found === "no" || (!web.details.length && !web.whatItDoes) ? (
      <Banner tone="muted" title="We couldn't find the business online.">That&apos;s normal for a new business. Everything below comes from what you gave us.</Banner>
    ) : (
      <Banner tone={web.found === "yes" ? "good" : "accent"} title={web.found === "yes" ? `We found ${b?.name ?? "your business"} online.` : "We found pages that might be about your business."}>
        Check each detail below. Mark what&apos;s right as <b>Correct</b>; anything you leave goes in as a suggestion for you to confirm later, and anything <b>Not right</b> is dropped.{" "}
        <button type="button" className="font-medium underline underline-offset-2" onClick={() => setNotMine(true)}>This isn&apos;t my business</button>
      </Banner>
    )
  ) : null;

  const extra =
    visible.length > 0 ? (
      <Card className="p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Details we picked up</h2>
          <p className="flex items-center gap-3 text-xs text-muted">
            {visible.filter((x) => x.decision === "confirmed").length} of {visible.length} marked correct
            {visible.some((x) => x.decision === "later") && (
              <button type="button" onClick={() => setRows((all) => all.map((x) => (x.decision === "later" && !(notMine && x.source === "RESEARCH") ? { ...x, decision: "confirmed" } : x)))} className="font-medium text-ink underline-offset-2 hover:underline">
                Mark the rest correct
              </button>
            )}
          </p>
        </div>
        <p className="mt-1 text-sm text-muted">Only details you mark correct count as confirmed in your plan.</p>
        <ul className="mt-4 divide-y divide-line-soft">
          {visible.map((x) => (
            <DetailRow key={x.id} row={x} onChange={(p) => set(x.id, p)} />
          ))}
        </ul>
      </Card>
    ) : null;

  return (
    <div className="space-y-5">
      {onBack && (
        <button type="button" onClick={onBack} className="text-sm font-medium text-muted hover:text-ink">← Back</button>
      )}
      {banner}
      {r?.notes.map((n) => <p key={n} className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{n}</p>)}
      {files.length > 0 && <p className="text-sm text-muted">Your {files.length === 1 ? "file goes" : `${files.length} files go`} into the plan&apos;s Documents when you create it, where you can check every figure we read from {files.length === 1 ? "it" : "them"}.</p>}
      {uploadErrors.map((e) => <p key={e} className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{e}</p>)}
      <IntakeForm
        key={notMine ? "nm" : "m"}
        initial={initial}
        hints={hints}
        naicsInitial={r?.naics.length ? { suggestions: r.naics } : null}
        details={payload}
        intro={intro}
        extra={extra}
        onCreated={files.length ? onCreated : undefined}
        submitLabel={r ? "Looks right, create my plan" : undefined}
      />
    </div>
  );
}

function Banner({ tone, title, children }: { tone: "good" | "accent" | "muted"; title: string; children: React.ReactNode }) {
  return (
    <div className={cx("rounded-2xl border p-4 text-sm", tone === "good" ? "border-ok/25 bg-ok-soft" : tone === "accent" ? "border-accent/30 bg-accent-soft" : "border-line bg-surface")}>
      <p className="font-medium text-ink">{title}</p>
      <p className="mt-1 text-ink-soft">{children}</p>
    </div>
  );
}

const DECISIONS: [DetailDecision, string][] = [
  ["confirmed", "Correct"],
  ["later", "Check later"],
  ["wrong", "Not right"],
];

function DetailRow({ row, onChange }: { row: Row; onChange: (p: Partial<Row>) => void }) {
  const [editing, setEditing] = useState(false);
  const page = row.pages?.[0];
  return (
    <li className={cx("grid gap-3 py-3.5 sm:grid-cols-[1fr_auto] sm:items-center", row.decision === "wrong" && "opacity-55")}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-muted">{row.label}</span>
          {row.edited ? (
            <Source>You edited this</Source>
          ) : row.source === "OWNER" ? (
            <Source><MicIcon className="h-3 w-3" /> You told us</Source>
          ) : row.source === "DOCUMENT" ? (
            <Source>From {row.file ?? "your file"}</Source>
          ) : page ? (
            <a href={page.url} target="_blank" rel="noopener noreferrer" title={page.snippet} className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line hover:text-ink">
              Web · {hostOf(page.url)} ↗
            </a>
          ) : null}
        </div>
        {editing ? (
          <input
            autoFocus
            onFocus={(e) => e.target.select()}
            className={cx(inputCls, "mt-1.5 h-9")}
            defaultValue={row.value}
            onBlur={(e) => {
              const v = e.target.value.trim();
              setEditing(false);
              if (v && v !== row.value) onChange({ value: v, edited: true, decision: "confirmed" });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
          />
        ) : (
          <p className={cx("mt-0.5 text-[15px] text-ink", row.decision === "wrong" && "line-through")}>
            {row.value}{" "}
            <button type="button" onClick={() => setEditing(true)} className="ml-1 text-xs font-medium text-muted underline-offset-2 hover:text-ink hover:underline">Edit</button>
          </p>
        )}
      </div>
      <div role="radiogroup" aria-label={`Is the ${row.label} right?`} className="inline-flex rounded-lg border border-line bg-paper p-0.5 text-xs">
        {DECISIONS.map(([d, l]) => (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={row.decision === d}
            onClick={() => onChange({ decision: d })}
            className={cx(
              "rounded-md px-2.5 py-1.5 font-medium transition-colors",
              row.decision === d ? (d === "confirmed" ? "bg-ok text-white" : d === "wrong" ? "bg-danger text-white" : "bg-surface text-ink shadow-sm") : "text-muted hover:text-ink",
            )}
          >
            {l}
          </button>
        ))}
      </div>
    </li>
  );
}

function Source({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-soft ring-1 ring-line">{children}</span>;
}
