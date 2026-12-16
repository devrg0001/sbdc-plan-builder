import { describe, it, expect } from "vitest";
import { lendingRubric } from "../lending";
import { investorRubric } from "../investor";

describe("lending rubric (Business Plan Outline and Checklist.doc)", () => {
  const rubricItems = lendingRubric.sections.flatMap((s) => s.items.filter((i) => (i.origin ?? "RUBRIC") === "RUBRIC"));

  it("transcribes all 49 checklist items", () => {
    expect(rubricItems).toHaveLength(49);
  });

  it("has the checklist's 12 scored sections in rubric order", () => {
    const scored = lendingRubric.sections.filter((s) => s.items.some((i) => (i.origin ?? "RUBRIC") === "RUBRIC")).map((s) => s.title);
    expect(scored).toEqual([
      "Cover Page", "Table Of Contents", "Executive Summary", "Business Description", "Location Analysis",
      "Management Team", "Market Analysis", "Competitor Analysis", "Marketing", "Financial Section",
      "Financial Projections", "Structure",
    ]);
  });

  it("asks for 3-4 competitors and loan + owner contribution, verbatim", () => {
    const texts = rubricItems.map((i) => i.text);
    expect(texts).toContain("List 3-4 closest competitors and background is provided on each");
    expect(texts).toContain("Loan amount requested in addition to owner contribution");
  });

  it("marks lender-expected extras as SBA_PRACTICE, not rubric", () => {
    const extras = lendingRubric.sections.flatMap((s) => s.items.filter((i) => i.origin === "SBA_PRACTICE")).map((i) => i.key);
    expect(extras).toEqual(expect.arrayContaining(["opening_balance_sheet", "break_even", "debt_service"]));
  });
});

describe.each([lendingRubric, investorRubric])("$key integrity", (def) => {
  it("has unique section keys and unique item keys within each section", () => {
    const sk = def.sections.map((s) => s.key);
    expect(new Set(sk).size).toBe(sk.length);
    for (const s of def.sections) {
      const ik = s.items.map((i) => i.key);
      expect(new Set(ik).size, s.key).toBe(ik.length);
    }
  });

  it("gives every item at least one way to be satisfied", () => {
    for (const s of def.sections) for (const i of s.items) expect(i.satisfiedBy.length, `${s.key}.${i.key}`).toBeGreaterThan(0);
  });

  it("uses dotted fact keys", () => {
    for (const s of def.sections) for (const i of s.items) for (const f of i.requiredFacts ?? []) expect(f).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });
});

describe("investor rubric", () => {
  it("covers the 16 client-profile fields plus header", () => {
    expect(investorRubric.sections.filter((s) => s.output === "profile")).toHaveLength(17);
  });
  it("limits manufacturing slide to product businesses", () => {
    const m = investorRubric.sections.find((s) => s.key === "deck_manufacturing")!;
    expect(m.items.every((i) => i.appliesWhen === "product_business")).toBe(true);
  });
});
