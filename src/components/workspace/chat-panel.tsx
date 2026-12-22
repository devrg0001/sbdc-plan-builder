"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { WsMessage } from "./types";
import { ChatMarkdown } from "./draft-view";
import { Button, cx } from "@/components/ui";
import { LogoMark } from "@/components/wordmark";
import { appendPhrase, MicButton, useDictation } from "@/components/dictation";

type Ev = { type: "text"; delta: string } | { type: "break" } | { type: "activity"; text: string } | { type: "state" } | { type: "error"; message: string } | { type: "done" };

export function ChatPanel({ planId, initial, readOnly, advisorReady }: { planId: string; initial: WsMessage[]; readOnly: boolean; advisorReady: boolean }) {
  const router = useRouter();
  const [messages, setMessages] = useState<WsMessage[]>(initial);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const dict = useDictation((phrase) => setText((t) => appendPhrase(t, phrase)));
  // Kept apart from `messages`: the transcript is reloaded from the server after each turn,
  // and a turn's error must survive that until the owner sends again.
  const [lastError, setLastError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // When idle, the server transcript is the source of truth: adopt a new one once no turn is
  // streaming (adjusting state during render, rather than in an effect).
  const [synced, setSynced] = useState(initial);
  if (!busy && initial !== synced) {
    setSynced(initial);
    setMessages(initial);
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: busy ? "smooth" : "auto", block: "end" });
  }, [messages, lastError, busy]);

  const refreshSoon = () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => router.refresh(), 150);
  };

  async function send(message: string | null) {
    if (busy) return;
    setBusy(true);
    setLastError(null);
    const advisorId = `a-${Date.now()}`;
    setMessages((m) => [
      ...m,
      ...(message ? [{ id: `o-${Date.now()}`, who: "owner" as const, text: message, activities: [] }] : []),
      { id: advisorId, who: "advisor", text: "", activities: [] },
    ]);
    const patch = (fn: (msg: WsMessage) => WsMessage) => setMessages((m) => m.map((x) => (x.id === advisorId ? fn(x) : x)));

    try {
      const res = await fetch(`/api/plans/${planId}/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message }) });
      if (!res.ok || !res.body) throw new Error((await res.text()) || `Request failed (${res.status})`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const ev = JSON.parse(part.slice(6)) as Ev;
          if (ev.type === "text") patch((x) => ({ ...x, text: x.text + ev.delta }));
          else if (ev.type === "break") patch((x) => ({ ...x, text: x.text && !x.text.endsWith("\n\n") ? x.text + "\n\n" : x.text }));
          else if (ev.type === "activity") patch((x) => ({ ...x, activities: [...x.activities, ev.text] }));
          else if (ev.type === "error") {
            patch((x) => ({ ...x, error: ev.message }));
            setLastError(ev.message);
          }
          else if (ev.type === "state") refreshSoon();
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Connection lost.";
      patch((x) => ({ ...x, error: msg }));
      setLastError(msg);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    if (dict.listening) dict.stop();
    setText("");
    void send(t);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-6">
        {messages.length === 0 && (
          <div className="mx-auto mt-14 max-w-sm text-center">
            <LogoMark className="mx-auto h-12 w-12" />
            <p className="font-display mt-5 text-2xl font-medium">Your plan advisor</p>
            <p className="mt-2 text-sm leading-6 text-muted">
              It works through the SBDC rubric with you one section at a time, asks only for what it can&apos;t look up, and drafts each section for you to review. It will never fill a gap with a guess.
            </p>
            {!readOnly && (
              <Button className="mt-5" onClick={() => send(null)} disabled={busy || !advisorReady}>
                Start the interview
              </Button>
            )}
            {!advisorReady && <p className="mt-3 text-xs text-warn">The AI advisor isn&apos;t configured on this server yet (missing API key).</p>}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={cx("animate-rise flex gap-3", m.who === "owner" ? "justify-end" : "justify-start")}>
            {m.who === "advisor" && <LogoMark className="mt-0.5 h-7 w-7 shrink-0" />}
            <div className={cx("max-w-[85%] text-[15px] leading-[1.65]", m.who === "owner" ? "rounded-2xl rounded-br-md bg-ink px-4 py-2.5 text-white shadow-[var(--shadow-button)]" : "min-w-0 rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3 text-ink shadow-[var(--shadow-card)]")}>
              {m.who === "owner" ? <p className="whitespace-pre-wrap">{m.text}</p> : m.text ? <ChatMarkdown text={m.text} /> : null}
              {m.who === "advisor" && !m.text && !m.error && busy && m === messages.at(-1) && <TypingDots />}
              {m.activities.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-1.5 border-t border-line-soft pt-2.5">
                  {m.activities.map((a, i) => (
                    <li key={i} className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
                      <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="m2.5 6.5 2.5 2 4.5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      {a}
                    </li>
                  ))}
                </ul>
              )}
              {m.error && <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{m.error}</p>}
            </div>
          </div>
        ))}
        {lastError && !busy && <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">{lastError}</p>}
        <div ref={endRef} />
      </div>

      {!readOnly && messages.length > 0 && (
        <form onSubmit={submit} className="border-t border-line bg-paper px-5 pb-3 pt-3">
          <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 shadow-[var(--shadow-card)] transition-shadow focus-within:border-ink/40 focus-within:shadow-[0_0_0_3px_rgba(19,35,58,0.08)]">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) submit(e);
              }}
              rows={2}
              placeholder={busy ? "The advisor is replying…" : "Type your answer… (Shift+Enter for a new line)"}
              className="max-h-40 min-h-[44px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-missing focus-visible:shadow-none"
              disabled={!advisorReady}
            />
            {dict.supported && <MicButton listening={dict.listening} onClick={dict.listening ? dict.stop : dict.start} disabled={!advisorReady} />}
            <Button type="submit" disabled={busy || !text.trim() || !advisorReady} className="h-9 rounded-xl px-3.5" aria-label="Send">
              Send
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Button>
          </div>
          {dict.listening ? (
            <p className="mt-1.5 flex items-center gap-1.5 px-1 text-[12px] text-danger" aria-live="polite">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-danger" />
              Listening. Talk as long as you like, then press Send.{dict.interim && <span className="truncate text-muted">“{dict.interim}”</span>}
            </p>
          ) : dict.error ? (
            <p className="mt-1.5 px-1 text-[11px] text-warn">{dict.error}</p>
          ) : (
            <p className="mt-1.5 px-1 text-[11px] text-muted">
              Don&apos;t share Social Security or EIN numbers; the plan doesn&apos;t need them and they&apos;re masked automatically.{dict.supported && " The mic turns speech into text in your browser (Chrome does this on Google's servers)."}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <span className="inline-flex gap-1 py-2" aria-label="Advisor is typing">
      {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-missing" style={{ animationDelay: `${i * 150}ms` }} />)}
    </span>
  );
}
