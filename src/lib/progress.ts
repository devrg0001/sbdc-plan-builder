import type { ItemStatus } from "@/generated/prisma/enums";

export interface ProgressInput {
  status: ItemStatus;
  optional: boolean;
  /** Section output; "review" items (Structure) are counselor-scored and excluded from owner completion. */
  output?: string;
  /** Filled automatically by the export engine (e.g. TOC page numbers); not owner work. */
  automatic?: boolean;
}

export interface Progress {
  total: number;
  confirmed: number;
  drafted: number;
  missing: number;
  /** 0–100, confirmed share of required, applicable items. */
  percent: number;
}

/** Completion counts only required, applicable, owner-facing items. Drafted counts half until confirmed. */
export function computeProgress(items: ProgressInput[]): Progress {
  const relevant = items.filter((i) => !i.optional && i.status !== "NOT_APPLICABLE" && i.output !== "review" && !i.automatic);
  const confirmed = relevant.filter((i) => i.status === "CONFIRMED").length;
  const drafted = relevant.filter((i) => i.status === "DRAFTED").length;
  const missing = relevant.length - confirmed - drafted;
  const percent = relevant.length === 0 ? 100 : Math.round(((confirmed + drafted * 0.5) / relevant.length) * 100);
  return { total: relevant.length, confirmed, drafted, missing, percent };
}
