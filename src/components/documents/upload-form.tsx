"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, cx } from "@/components/ui";
import { DOC_TYPES, DOC_TYPE_LABEL } from "@/lib/extraction/doc-types";

const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,.docx,.xlsx,.csv,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";

export function UploadForm({ planId }: { planId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [docType, setDocType] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [messages, setMessages] = useState<{ name: string; ok: boolean; text: string }[]>([]);

  async function upload(files: FileList | File[]) {
    const list = Array.from(files).slice(0, 10);
    if (!list.length) return;
    setBusy(true);
    setMessages([]);
    for (const file of list) {
      const form = new FormData();
      form.set("file", file);
      if (docType) form.set("docType", docType);
      try {
        const res = await fetch(`/api/plans/${planId}/documents`, { method: "POST", body: form });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setMessages((m) => [...m, { name: file.name, ok: res.ok, text: res.ok ? "Uploaded. Reading it now." : (body.error ?? "Upload failed.") }]);
      } catch {
        setMessages((m) => [...m, { name: file.name, ok: false, text: "Upload failed. Check your connection." }]);
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void upload(e.dataTransfer.files);
        }}
        className={cx("rounded-lg border border-dashed px-5 py-6 text-center transition-colors", drag ? "border-ink bg-paper" : "border-line")}
      >
        <p className="text-sm font-medium">Drop files here, or</p>
        <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
          <label className="text-sm text-ink-soft">
            <span className="sr-only">Document type</span>
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="h-10 rounded-lg border border-line bg-surface px-3 text-sm">
              <option value="">Type: let us figure it out</option>
              {DOC_TYPES.filter((t) => t !== "other").map((t) => (
                <option key={t} value={t}>
                  {DOC_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : "Choose files"}
          </Button>
          <input ref={input} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => e.target.files && void upload(e.target.files)} />
        </div>
        <p className="mt-3 text-xs text-muted">PDF, photo (PNG, JPEG, WebP), Word (.docx), Excel (.xlsx) or CSV, up to 25 MB each (PDFs up to 100 pages). QuickBooks reports can be exported to Excel, CSV or PDF.</p>
      </div>
      {messages.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {messages.map((m, i) => (
            <li key={i} className={m.ok ? "text-ok" : "text-warn"}>
              <span className="font-medium">{m.name}:</span> {m.text}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
