"use client";

import Link from "next/link";
import { useTransition } from "react";
import { remove, retry } from "@/app/(workspace)/plans/[planId]/documents/actions";

export function DocumentActions({ planId, docId, status, owner }: { planId: string; docId: string; status: string; owner: boolean }) {
  const [pending, start] = useTransition();
  const canOpen = status === "NEEDS_REVIEW" || status === "REVIEWED";
  return (
    <div className="flex items-center justify-end gap-3 text-sm">
      {canOpen && (
        <Link href={`/plans/${planId}/documents/${docId}`} className="font-medium text-ink underline-offset-4 hover:underline">
          {status === "NEEDS_REVIEW" && owner ? "Review" : "Open"}
        </Link>
      )}
      {owner && status === "FAILED" && (
        <button disabled={pending} onClick={() => start(() => retry(planId, docId))} className="font-medium text-ink hover:underline disabled:opacity-50">
          Retry
        </button>
      )}
      {owner && (
        <button
          disabled={pending}
          onClick={() => {
            if (confirm("Delete this document? The file and anything read from it are removed. Figures you already confirmed stay in your plan.")) start(() => remove(planId, docId));
          }}
          className="text-muted hover:text-warn disabled:opacity-50"
        >
          Delete
        </button>
      )}
    </div>
  );
}
