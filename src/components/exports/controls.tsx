"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { deleteLogo, startExport } from "@/app/(workspace)/plans/[planId]/exports/actions";

export function ExportButton({ planId, group, label, placeholders }: { planId: string; group: string; label: string; placeholders: number }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const go = () =>
    start(async () => {
      await startExport(planId, group);
      setConfirming(false);
    });
  if (confirming)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-warn">{placeholders} placeholder{placeholders === 1 ? "" : "s"} will print as [CONFIRM: …].</span>
        <Button variant="secondary" onClick={() => setConfirming(false)} disabled={pending}>Cancel</Button>
        <Button onClick={go} disabled={pending}>{pending ? "Starting…" : "Export anyway"}</Button>
      </div>
    );
  return (
    <Button onClick={() => (placeholders > 0 ? setConfirming(true) : go())} disabled={pending}>
      {pending ? "Starting…" : label}
    </Button>
  );
}

export function LogoForm({ planId, preview }: { planId: string; preview: string | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  async function upload(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    const res = await fetch(`/api/plans/${planId}/logo`, { method: "POST", body: form });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res.ok) setError(body.error ?? "Upload failed.");
    if (input.current) input.current.value = "";
    router.refresh();
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-16 w-32 items-center justify-center rounded-lg border border-line bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {preview ? <img src={preview} alt="Current logo" className="max-h-14 max-w-28 object-contain" /> : <span className="text-xs text-muted">No logo</span>}
      </div>
      <label className="cursor-pointer text-sm font-medium text-ink underline underline-offset-4">
        {busy ? "Uploading…" : preview ? "Replace logo" : "Upload a logo"}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
      </label>
      {preview && (
        <button type="button" className="text-sm text-muted hover:text-ink" disabled={pending} onClick={() => start(() => deleteLogo(planId))}>
          Remove
        </button>
      )}
      {error && <p className="w-full text-sm text-warn">{error}</p>}
    </div>
  );
}
