import { describe, expect, it } from "vitest";
import { isDetailKey, normaliseUrl, parseLookup, stageFromStart } from "../quickstart-shared";
import { checkQuery } from "../research/guard";
import { appendPhrase } from "../../components/dictation";

describe("parseLookup", () => {
  it("keeps cited detail lines and maps them to fact keys", () => {
    const r = parseLookup(
      [
        "FOUND: yes",
        "WHAT_IT_DOES: Family-run seafood market and wholesaler. {{src:0}}",
        "STARTED: September 1989 {{src:0}} {{src:1}}",
        "PHONE: 910-555-1717 {{src:1}}",
        "WEBSITE: finestkindseafoods.com {{src:2}}",
      ].join("\n"),
    );
    expect(r.found).toBe("yes");
    expect(r.whatItDoes).toEqual({ value: "Family-run seafood market and wholesaler.", pages: [0] });
    expect(r.lines).toEqual([
      { key: "business.start_date", value: "September 1989", pages: [0, 1] },
      { key: "business.phone", value: "910-555-1717", pages: [1] },
      { key: "business.website", value: "finestkindseafoods.com", pages: [2] },
    ]);
  });

  it("drops lines with no source, unknown tags and 'not found' values", () => {
    const r = parseLookup("FOUND: unsure\nHOURS: Mon–Sat 7–3\nOWNER: Jane Doe {{src:0}}\nEMAIL: not found {{src:1}}\nADDRESS: 2456 Main St {{src:0}}");
    expect(r.found).toBe("unsure");
    expect(r.lines.map((l) => l.key)).toEqual(["business.address"]);
  });

  it("tolerates bullets and bold labels, and keeps the first of a repeated key", () => {
    const r = parseLookup("- **FOUND:** no\n* **HOURS:** 9-5 {{src:0}}\nHOURS: 8-4 {{src:1}}");
    expect(r.found).toBe("no");
    expect(r.lines).toEqual([{ key: "operations.hours", value: "9-5", pages: [0] }]);
  });
});

describe("quick start helpers", () => {
  it("only allows the listed detail keys", () => {
    expect(isDetailKey("business.phone")).toBe(true);
    expect(isDetailKey("people.owners")).toBe(false);
    expect(isDetailKey("toString")).toBe(false);
  });

  it("suggests EXISTING only for a past start year", () => {
    const now = new Date("2026-12-17");
    expect(stageFromStart("Founded in 1989", now)).toBe("EXISTING");
    expect(stageFromStart("Opening spring 2026", now)).toBeNull();
    expect(stageFromStart(undefined, now)).toBeNull();
  });

  it("normalises websites and rejects non-web values", () => {
    expect(normaliseUrl("finestkindseafoods.com")).toBe("https://finestkindseafoods.com/");
    expect(normaliseUrl("https://example.com/menu).")).toBe("https://example.com/menu");
    expect(normaliseUrl("javascript:alert(1)")).toBeNull();
    expect(normaliseUrl("call us")).toBeNull();
  });

  it("the lookup query (name and town) passes the identifier guard", () => {
    expect(checkQuery('"Harbor Light Coffee" Bethlehem, Pennsylvania', [])).toMatchObject({ ok: true });
    const r = checkQuery('"Harbor Light" 123-45-6789 Bethlehem', []);
    expect(r.ok).toBe(true);
    expect(r.query).not.toMatch(/6789/);
  });

  it("joins dictated phrases into running text", () => {
    expect(appendPhrase("", "we sell fish")).toBe("We sell fish");
    expect(appendPhrase("We sell fish", "and we deliver")).toBe("We sell fish and we deliver");
    expect(appendPhrase("We sell fish.", "we opened in 1989")).toBe("We sell fish. We opened in 1989");
  });
});
