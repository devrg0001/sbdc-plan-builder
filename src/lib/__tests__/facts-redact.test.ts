import { describe, it, expect } from "vitest";
import { tokensIn, resolveTokens, renderPlain, checkDraft, confirmedKeys, formatFactValue, type FactLite } from "../facts";
import { maskIdentifiers } from "../redact";

const facts = new Map<string, FactLite>([
  ["lease.monthly_rent", { key: "lease.monthly_rent", label: "monthly rent", value: 2400, unit: "USD", status: "CONFIRMED" }],
  ["business.name", { key: "business.name", label: "business name", value: "Harbor Light Coffee Roasters", status: "CONFIRMED" }],
  ["lease.term", { key: "lease.term", label: "lease term", value: null, status: "NEEDED" }],
  ["operations.hours", { key: "operations.hours", label: "hours", value: "Mon–Sat 6am–3pm", status: "PROPOSED" }],
]);

describe("fact tokens", () => {
  it("finds unique tokens", () => {
    expect(tokensIn("{{fact:a.b}} and {{fact:a.b}} and {{fact:c.d_e}}")).toEqual(["a.b", "c.d_e"]);
  });

  it("renders confirmed values and placeholders for unknowns", () => {
    const md = "{{fact:business.name}} pays {{fact:lease.monthly_rent}} per month on a {{fact:lease.term}} lease.";
    expect(renderPlain(md, facts)).toBe("Harbor Light Coffee Roasters pays $2,400 per month on a [CONFIRM: lease term] lease.");
  });

  it("marks proposed (unconfirmed) values distinctly", () => {
    const segs = resolveTokens("Open {{fact:operations.hours}}.", facts);
    expect(segs[1]).toMatchObject({ kind: "fact", state: "proposed", text: "Mon–Sat 6am–3pm" });
    expect(renderPlain("Open {{fact:operations.hours}}.", facts)).toBe("Open [CONFIRM: Mon–Sat 6am–3pm].");
  });

  it("renders a token for a fact that doesn't exist as a placeholder, never blank", () => {
    expect(renderPlain("{{fact:x.y}}", facts)).toBe("[CONFIRM: x.y]");
  });

  it("formats units", () => {
    expect(formatFactValue({ value: 15, unit: "USD" })).toBe("$15");
    expect(formatFactValue({ value: "12", unit: "%" })).toBe("12%");
    expect(formatFactValue({ value: 2000, unit: "sq ft" })).toBe("2,000 sq ft");
    expect(formatFactValue({ value: "2400", unit: "USD" })).toBe("$2,400");
    expect(formatFactValue({ value: "7.5", unit: "USD" })).toBe("$7.50");
    expect(formatFactValue({ value: "16", unit: "USD/hr" })).toBe("$16/hr");
    expect(formatFactValue({ value: "SBA loan: 185,000", unit: "USD" })).toBe("SBA loan: 185,000");
  });

  it("doesn't double a unit the prose already states", () => {
    const facts = new Map<string, FactLite>([
      ["m.years", { key: "m.years", label: "Years", value: "9", unit: "years", status: "CONFIRMED" }],
      ["m.ig", { key: "m.ig", label: "IG", value: "3", unit: "posts/week", status: "CONFIRMED" }],
      ["f.sqft", { key: "f.sqft", label: "Size", value: "1650", unit: "sq ft", status: "CONFIRMED" }],
      ["o.wage", { key: "o.wage", label: "Wage", value: "16", unit: "USD/hr", status: "CONFIRMED" }],
    ]);
    expect(renderPlain("for {{fact:m.years}} years, posting {{fact:m.ig}} times per week", facts)).toBe(
      "for 9 years, posting 3 times per week",
    );
    expect(renderPlain("a {{fact:f.sqft}} space at {{fact:o.wage}} per hr", facts)).toBe("a 1,650 sq ft space at $16 per hr");
    expect(renderPlain("{{fact:m.ig}}, {{fact:o.wage}}.", facts)).toBe("3 posts/week, $16/hr.");
  });
});

describe("checkDraft", () => {
  const known = new Set(facts.keys());
  it("flags unknown tokens", () => {
    expect(checkDraft("{{fact:nope.key}}", known).unknownTokens).toEqual(["nope.key"]);
  });
  it("flags literal figures typed into prose but not ones inside tokens", () => {
    const c = checkDraft("Rent is {{fact:lease.monthly_rent}}. Staff earn $15/hr and margins are 62%. Call 610-555-0100. 1,800 sq ft.", known);
    expect(c.literalFigures).toEqual(expect.arrayContaining(["$15", "62%", "610-555-0100", "1,800 sq ft"]));
    expect(c.unknownTokens).toEqual([]);
  });
  it("accepts plain prose with no figures", () => {
    expect(checkDraft("We roast in small batches and sell to cafés.", known).literalFigures).toEqual([]);
  });
});

describe("confirmedKeys", () => {
  it("derives collection keys from people and competitors", () => {
    const k = confirmedKeys([...facts.values()], [{ kind: "OWNER", confirmed: true }, { kind: "ADVISOR", confirmed: false }], [{ confirmed: true }, { confirmed: true }, { confirmed: true }]);
    expect(k.has("people.owners")).toBe(true);
    expect(k.has("people.advisors")).toBe(false);
    expect(k.has("competitors.confirmed")).toBe(true);
    expect(k.has("lease.term")).toBe(false);
    expect(k.has("lease.monthly_rent")).toBe(true);
  });
});

describe("maskIdentifiers", () => {
  it("masks SSNs and EINs but keeps the last four", () => {
    const r = maskIdentifiers("My SSN is 123-45-6789 and EIN 12-3456789.");
    expect(r.text).toBe("My SSN is XXX-XX-6789 and EIN XX-XXX6789.");
    expect(r.masked).toBe(2);
  });
  it("leaves phone numbers, prices and years alone", () => {
    const s = "Call 610-555-0100. Rent $2,400. Since 2019.";
    expect(maskIdentifiers(s)).toEqual({ text: s, masked: 0 });
  });
});
