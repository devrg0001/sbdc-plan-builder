import type { ItemStatus, FactStatus, Track } from "@/generated/prisma/enums";

export interface WsItem {
  key: string;
  text: string;
  status: ItemStatus;
  optional: boolean;
  automatic: boolean;
  satisfiedBy: string[];
  naReason: string | null;
}

export interface WsSection {
  key: string;
  title: string;
  output: string;
  description: string | null;
  approved: boolean;
  markdown: string | null;
  draftSource: "advisor" | "owner" | null;
  items: WsItem[];
}

export interface WsFact {
  id: string;
  key: string;
  label: string;
  value: unknown;
  unit: string | null;
  status: FactStatus;
  prompt: string | null;
  example: string | null;
}

export interface WsMessage {
  id: string;
  who: "owner" | "advisor";
  text: string;
  activities: string[];
  error?: string;
}

export interface WorkspaceProps {
  planId: string;
  businessName: string;
  track: Track;
  sections: WsSection[];
  currentSectionKey: string;
  facts: WsFact[];
  people: { kind: string; confirmed: boolean }[];
  transcript: WsMessage[];
  readOnly: boolean;
  advisorReady: boolean;
  review: { openComments: number; status: string };
  documents: { total: number; toReview: number; processing: number };
  financials: { started: boolean; needed: number; approved: boolean };
  /** Sources in appendix order: drafts' {{cite:ID}} markers print as [n]. */
  citations: WsCitation[];
  research: { sources: number; competitorsProposed: number; competitorsConfirmed: number };
}

export interface WsCitation {
  id: string;
  n: number;
  title: string;
  url: string;
}
