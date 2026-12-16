import { describe, expect, it } from "vitest";
import { findPlaceholders, markdownToBlocks, sanitizeLatin, textRuns, type PlanDoc } from "@/lib/export/doc";
import { money } from "@/lib/export/statements";
import { imageSize, usableAccent, contrast } from "@/lib/export/image";
import type { FactLite } from "@/lib/facts";

const facts = new Map<string, FactLite>([
  ["lease.monthly_rent", { key: "lease.monthly_rent", label: "monthly rent", value: 3350, unit: "USD", status: "CONFIRMED" }],
  ["lease.term", { key: "lease.term", label: "lease term", value: 5, unit: "years", status: "PROPOSED" }],
  ["business.phone", { key: "business.phone", label: "business phone", value: null, status: "NEEDED" }],
]);

describe("markdownToBlocks", () => {
  it("prints confirmed facts and turns the rest into placeholders", () => {
    const blocks = markdownToBlocks("Rent is {{fact:lease.monthly_rent}} for {{fact:lease.term}}. Call {{fact:business.phone}}.", facts);
    expect(blocks).toHaveLength(1);
    const b = blocks[0];
    if (b.t !== "para") throw new Error("expected a paragraph");
    const text = b.runs.map((r) => r.text).join("");
    expect(text).toContain("$3,350");
    expect(text).toContain("[CONFIRM: 5 years]");
    expect(text).toContain("[CONFIRM: business phone]");
    expect(b.runs.filter((r) => r.placeholder)).toHaveLength(2);
  });

  it("keeps headings, lists, tables and emphasis", () => {
    const md = "## Hours\n\n- **Mon–Fri** 6am\n- Sat {{fact:lease.monthly_rent}}\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n> note";
    const blocks = markdownToBlocks(md, facts);
    expect(blocks.map((b) => b.t)).toEqual(["heading", "list", "table", "callout"]);
    const list = blocks[1];
    if (list.t !== "list") throw new Error();
    expect(list.items[0][0]).toMatchObject({ text: "Mon–Fri", bold: true });
  });

  it("flags literal [CONFIRM: …] text written in a draft", () => {
    expect(textRuns("Owner: [CONFIRM: name] here").filter((r) => r.placeholder)).toEqual([{ text: "[CONFIRM: name]", placeholder: true }]);
  });
});

describe("findPlaceholders", () => {
  it("counts placeholders in paragraphs and table cells, by section", () => {
    const doc: PlanDoc = {
      kind: "plan", title: "t", businessName: "b", toc: false, disclaimer: "d", accent: "000000",
      sections: [
        { heading: "One", blocks: [{ t: "para", runs: textRuns("a [CONFIRM: x] b") }] },
        { heading: "Two", blocks: [{ t: "table", columns: [{ label: "A" }], rows: [{ cells: ["[CONFIRM: y]"] }, { cells: ["fine"] }] }] },
      ],
    };
    expect(findPlaceholders(doc)).toEqual([{ section: "One", text: "[CONFIRM: x]" }, { section: "Two", text: "[CONFIRM: y]" }]);
  });
});

describe("formatting helpers", () => {
  it("writes statement figures with parentheses for negatives", () => {
    expect(money(1234.4)).toBe("$1,234");
    expect(money(-72000)).toBe("($72,000)");
    expect(money(-5, { sign: false })).toBe("(5)");
    expect(money(null)).toBe("—");
  });
  it("replaces characters the embedded PDF font can't draw", () => {
    expect(sanitizeLatin("DSCR ≥ 1.25× ✓ café – “ok”")).toBe("DSCR >= 1.25x * café – “ok”");
    expect(sanitizeLatin("Łódź Ǆ")).toBe("Lódz DZ");
  });
  it("reads PNG dimensions and darkens light accents until white text passes AA", () => {
    const png = Buffer.alloc(32);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(200, 20);
    expect(imageSize(png)).toEqual({ width: 640, height: 200 });
    const a = usableAccent("F2C14E");
    expect(contrast(a, "FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
});

import { checkQuery } from "@/lib/research/guard";
describe("research query guard", () => {
  const people = ["Morgan Lee", "Sam Okafor"];
  it("refuses queries that name a person", () => {
    expect(checkQuery("Morgan Lee coffee experience Bethlehem", people).ok).toBe(false);
    expect(checkQuery("okafor roaster", people).ok).toBe(false);
  });
  it("strips emails, phones, street addresses and tax IDs", () => {
    const r = checkQuery("coffee shops near 218 W. Fourth Street Bethlehem PA call 610-555-0134 or me@x.com EIN 12-3456789", people);
    expect(r.ok).toBe(true);
    expect(r.query).toBe("coffee shops near Bethlehem PA call or EIN");
    expect(r.removed).toEqual(expect.arrayContaining(["phone number", "email address", "street address", "tax or social security number"]));
  });
  it("passes ordinary market questions unchanged", () => {
    expect(checkQuery("coffee shop industry growth 2026", people)).toEqual({ ok: true, query: "coffee shop industry growth 2026", removed: [] });
  });
});

import { checkDraft } from "@/lib/facts";
describe("draft citations", () => {
  it("accepts cite markers for stored sources and flags unknown ones", () => {
    const r = checkDraft("Shops grew. {{cite:abc123}} More. {{cite:zzz999}}", new Set(), new Set(["abc123"]));
    expect(r.unknownCites).toEqual(["zzz999"]);
    expect(r.literalFigures).toEqual([]);
  });
});
