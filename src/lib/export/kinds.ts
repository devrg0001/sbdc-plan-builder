/** Export kinds: what the owner asks for, and how each file is named and served. */
export const EXPORT_KINDS = {
  plan_docx: { label: "Business plan", format: "Word", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", suffix: "business-plan" },
  plan_pdf: { label: "Business plan", format: "PDF", ext: "pdf", mime: "application/pdf", suffix: "business-plan" },
  summary_docx: { label: "Loan request summary", format: "Word", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", suffix: "loan-summary" },
  summary_pdf: { label: "Loan request summary", format: "PDF", ext: "pdf", mime: "application/pdf", suffix: "loan-summary" },
  xlsx: { label: "Financial workbook", format: "Excel", ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", suffix: "financials" },
  profile_docx: { label: "Client profile", format: "Word", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", suffix: "client-profile" },
  profile_pdf: { label: "Client profile", format: "PDF", ext: "pdf", mime: "application/pdf", suffix: "client-profile" },
  deck_pptx: { label: "Pitch deck", format: "PowerPoint", ext: "pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", suffix: "pitch-deck" },
} as const;
export type ExportKind = keyof typeof EXPORT_KINDS;

export const EXPORT_GROUPS: Record<string, { label: string; description: string; kinds: ExportKind[]; tracks: ("LENDING" | "INVESTOR")[] }> = {
  plan: { label: "Business plan", description: "Cover, contents, every section in lender order, financial statements and an appendix of documents and sources.", kinds: ["plan_docx", "plan_pdf"], tracks: ["LENDING"] },
  summary: { label: "Loan request summary", description: "One page: the request, use of funds, the business and three-year projections.", kinds: ["summary_docx", "summary_pdf"], tracks: ["LENDING"] },
  profile: { label: "Early-stage client profile", description: "The SBDC profile investors scan: sixteen labelled sections, the five-year forecast and your deal terms, in three pages at most.", kinds: ["profile_docx", "profile_pdf"], tracks: ["INVESTOR"] },
  deck: { label: "Pitch deck", description: "A 16:9 PowerPoint, one slide per topic, with native charts from your model, your logo's color and speaker notes. Slide previews appear below when it's ready.", kinds: ["deck_pptx"], tracks: ["INVESTOR"] },
  xlsx: { label: "Financial workbook", description: "The model in Excel with live formulas, so a lender or investor can check every figure.", kinds: ["xlsx"], tracks: ["LENDING", "INVESTOR"] },
};

export function isExportKind(k: string): k is ExportKind {
  return k in EXPORT_KINDS;
}

export function exportFilename(businessName: string, kind: ExportKind, at: Date) {
  const k = EXPORT_KINDS[kind];
  const base = businessName.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "plan";
  return `${base}-${k.suffix}-${at.toISOString().slice(0, 10)}.${k.ext}`;
}

export interface StoredWarnings {
  placeholders: { section: string; text: string }[];
  notes: string[];
  pages?: number;
  /** Deck only: encrypted PNG previews of each slide, in order. */
  previews?: string[];
}
