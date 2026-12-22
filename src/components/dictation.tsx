"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

/**
 * Voice input through the browser's own speech recognition (Web Speech API). We never receive
 * audio: the browser turns speech into text and we get only the words, which then go through
 * the same masking as typed text. Note that some browsers do the recognition on their maker's
 * servers (Chrome sends audio to Google); the notice under each mic says so.
 */

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type SRCtor = new () => SpeechRecognitionLike;

function recognizer(): SRCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings, then try again.",
  "service-not-allowed": "Your browser won't allow voice input here. You can type instead.",
  "audio-capture": "No microphone was found.",
  network: "Voice input needs an internet connection in this browser.",
};

/**
 * Long-form dictation: keeps listening through pauses (browsers stop after a few seconds of
 * silence, so it restarts itself) until stop() is called. Final phrases go to onText as they
 * arrive; `interim` holds the phrase still being heard.
 */
export function useDictation(onText: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const want = useRef(false);
  const cb = useRef(onText);
  useEffect(() => {
    cb.current = onText;
  }, [onText]);
  useEffect(() => {
    // Feature detection has to wait for the browser; the server render has no window.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported(!!recognizer());
    return () => {
      want.current = false;
      rec.current?.abort();
    };
  }, []);

  const begin = useCallback(() => {
    const Ctor = recognizer();
    if (!Ctor) return;
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || "en-US";
    r.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const t = res[0].transcript;
        if (res.isFinal) {
          const clean = t.trim();
          if (clean) cb.current(clean);
        } else live += t;
      }
      setInterim(live.trim());
    };
    r.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      want.current = false;
      setError(ERRORS[e.error] ?? "Voice input stopped. You can try again or type instead.");
    };
    r.onend = () => {
      setInterim("");
      if (want.current) {
        try {
          r.start();
          return;
        } catch {
          /* fall through to stopped */
        }
      }
      setListening(false);
    };
    rec.current = r;
    r.start();
  }, []);

  const start = useCallback(() => {
    setError(null);
    want.current = true;
    setListening(true);
    try {
      begin();
    } catch {
      want.current = false;
      setListening(false);
      setError("Voice input couldn't start. You can type instead.");
    }
  }, [begin]);

  const stop = useCallback(() => {
    want.current = false;
    rec.current?.stop();
  }, []);

  return { supported, listening, interim, error, start, stop };
}

/** Appends a dictated phrase to existing text, capitalising it at the start of a sentence. */
export function appendPhrase(prev: string, phrase: string) {
  const head = prev.replace(/\s+$/, "");
  const cap = !head || /[.!?]$/.test(head);
  const p = cap ? phrase.charAt(0).toUpperCase() + phrase.slice(1) : phrase;
  return head ? `${head} ${p}` : p;
}

export function MicIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden>
      <rect x="7" y="2.5" width="6" height="10" rx="3" />
      <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" strokeLinecap="round" />
    </svg>
  );
}

/** Round mic toggle. Pulses while listening. */
export function MicButton({ listening, onClick, disabled, size = "md", label }: { listening: boolean; onClick: () => void; disabled?: boolean; size?: "md" | "lg"; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? "Stop voice input" : "Speak instead of typing"}
      title={listening ? "Stop" : "Speak instead of typing"}
      className={cx(
        "relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:opacity-40",
        size === "lg" ? "h-12 px-5 text-sm" : "h-9 w-9",
        listening ? "bg-danger text-white" : size === "lg" ? "bg-ink text-white hover:bg-ink-deep shadow-[var(--shadow-button)]" : "text-ink-soft hover:bg-paper hover:text-ink",
      )}
    >
      {listening && <span className="absolute inset-0 animate-ping rounded-full bg-danger/40" aria-hidden />}
      <MicIcon className={cx("relative", size === "lg" ? "h-5 w-5" : "h-[18px] w-[18px]")} />
      {size === "lg" && <span className="relative">{label ?? (listening ? "Stop" : "Talk it through")}</span>}
    </button>
  );
}

export const VOICE_NOTICE = "Voice is turned into text by your browser; some browsers (Chrome, for one) do that on their maker's servers. Don't say Social Security or EIN numbers.";
