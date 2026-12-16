import type { SatisfiedBy, ItemOrigin, Track } from "@/generated/prisma/enums";

export interface RubricItemDef {
  key: string;
  /** Checklist text exactly as written in the source template. */
  text: string;
  /** What the interviewer should ask or do, in plain language. */
  guidance?: string;
  /** Example answer shown to the owner. */
  example?: string;
  satisfiedBy: SatisfiedBy[];
  /** Fact keys that must be CONFIRMED before the item can be CONFIRMED. */
  requiredFacts?: string[];
  origin?: ItemOrigin;
  optional?: boolean;
  appliesWhen?: string;
}

export interface RubricSectionDef {
  key: string;
  title: string;
  exportHeading?: string;
  output?: "plan" | "review" | "profile" | "deck";
  description?: string;
  styleRef?: string;
  items: RubricItemDef[];
}

export interface RubricTemplateDef {
  key: string;
  version: number;
  track: Track;
  name: string;
  sourceFile: string;
  sections: RubricSectionDef[];
}
