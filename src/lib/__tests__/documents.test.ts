import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { decryptBlob, encryptBlob, parseMasterKey } from "../storage/crypto";
import { signDocumentLink, verifyDocumentLink } from "../signed-url";
import { countPages, sniffMime, UnreadableFile } from "../extraction/files";
import { maskDeep, sameValue, suggestFacts, suggestPerson, validate, type ExtractionData } from "../extraction/doc-types";

const m = (amount: number | null, page: number | null = 1) => ({ amount, page });
const t = (value: string | null, page: number | null = 1) => ({ value, page });

describe("file encryption", () => {
  const key = randomBytes(32);
  it("round-trips and uses a fresh data key per file", () => {
    const plain = Buffer.from("Schedule C, line 31: 41,250");
    const a = encryptBlob(plain, key);
    const b = encryptBlob(plain, key);
    expect(a.equals(b)).toBe(false);
    expect(a.includes(plain)).toBe(false);
    expect(decryptBlob(a, key).equals(plain)).toBe(true);
  });
  it("fails on the wrong key or a tampered file", () => {
    const blob = encryptBlob(Buffer.from("lease"), key);
    expect(() => decryptBlob(blob, randomBytes(32))).toThrow();
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;
    expect(() => decryptBlob(tampered, key)).toThrow();
  });
  it("requires a 32-byte master key", () => {
    expect(() => parseMasterKey(undefined)).toThrow();
    expect(() => parseMasterKey(Buffer.alloc(16).toString("base64"))).toThrow();
    expect(parseMasterKey(key.toString("base64")).length).toBe(32);
  });
});

describe("signed document links", () => {
  const secret = "test-secret";
  const now = 1_800_000_000_000;
  const params = (url: string) => new URL(url, "http://x").searchParams;
  it("accepts the right user before expiry only", () => {
    const p = params(signDocumentLink(secret, "doc1", "userA", now));
    expect(verifyDocumentLink(secret, "doc1", "userA", p.get("exp"), p.get("sig"), now + 60_000)).toBe(true);
    expect(verifyDocumentLink(secret, "doc1", "userB", p.get("exp"), p.get("sig"), now)).toBe(false);
    expect(verifyDocumentLink(secret, "doc2", "userA", p.get("exp"), p.get("sig"), now)).toBe(false);
    expect(verifyDocumentLink(secret, "doc1", "userA", p.get("exp"), p.get("sig"), now + 6 * 60_000)).toBe(false);
    expect(verifyDocumentLink("other", "doc1", "userA", p.get("exp"), p.get("sig"), now)).toBe(false);
    expect(verifyDocumentLink(secret, "doc1", "userA", String(Number(p.get("exp")) + 999), p.get("sig"), now)).toBe(false);
  });
});

describe("upload checks", () => {
  it("identifies files by content, not name", () => {
    expect(sniffMime(Buffer.from("%PDF-1.7\n..."))).toBe("application/pdf");
    expect(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffMime(Buffer.from("PK\u0003\u0004 word document"))).toBeNull();
    expect(sniffMime(Buffer.from("<html>"))).toBeNull();
  });
  it("counts PDF pages and rejects broken PDFs", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.addPage();
    expect(await countPages(Buffer.from(await doc.save()), "application/pdf")).toBe(2);
    await expect(countPages(Buffer.from("%PDF-1.7 not really"), "application/pdf")).rejects.toBeInstanceOf(UnreadableFile);
  });
});

describe("extraction checks", () => {
  const pnl = {
    document_summary: "", notes: [], form: "schedule_c", business_name: t("Shop"), period_start: t("2025-01-01"), period_end: t("2025-12-31"),
    revenue_lines: [{ label: "Gross receipts", amount: 100000, page: 1 }], total_revenue: m(100000), cost_of_goods_sold: m(40000), gross_profit: m(60000),
    expense_lines: [{ label: "Rent", amount: 20000, page: 1 }, { label: "Wages", amount: 25000, page: 1 }], total_expenses: m(45000), net_income: m(15000),
  } as ExtractionData<"income_statement">;

  it("passes a statement whose figures tie out", () => {
    expect(validate("income_statement", pnl, 2).every((c) => c.ok)).toBe(true);
  });
  it("flags totals that don't add up, and impossible pages", () => {
    const bad = { ...pnl, total_expenses: m(47000), net_income: m(15000, 9) };
    const checks = validate("income_statement", bad, 2);
    expect(checks.find((c) => c.id === "expense_sum")?.ok).toBe(false);
    expect(checks.find((c) => c.id === "net_income")?.ok).toBe(false);
    expect(checks.find((c) => c.id === "pages")?.message).toContain("9");
  });
  it("checks a quote's lines, tax and total", () => {
    const q = { document_summary: "", notes: [], vendor: t("ABC Builders"), quote_date: t(null), valid_until: t(null), purpose: t("build-out"),
      lines: [{ label: "Framing", amount: 30000, page: 1 }, { label: "Electrical", amount: 30500, page: 1 }], subtotal: m(62000), tax: m(null), total: m(62000) } as ExtractionData<"quote">;
    const checks = validate("quote", q, 1);
    expect(checks.find((c) => c.id === "lines_sum")).toMatchObject({ ok: false });
    expect(checks.find((c) => c.id === "lines_sum")?.message).toContain("$60,500");
  });
  it("checks that a balance sheet balances", () => {
    const b = { document_summary: "", notes: [], as_of: t("2025-12-31"), asset_lines: [], total_assets: m(100), liability_lines: [], total_liabilities: m(60), equity_lines: [], total_equity: m(30) } as ExtractionData<"balance_sheet">;
    expect(validate("balance_sheet", b, 1).find((c) => c.id === "balances")?.ok).toBe(false);
  });
});

describe("mapping to plan facts", () => {
  it("maps a lease onto the advisor's fact keys", () => {
    const lease = { document_summary: "", notes: [], landlord: t("Fourth St LLC"), premises_address: t("218 W. Fourth St, Bethlehem, PA"), square_feet: { value: 1650, page: 1 },
      monthly_rent: m(3350, 2), term_months: { value: 60, page: 1 }, start_date: t("2026-05-01"), security_deposit: m(6700, 2), rent_escalation: t("3% per year"),
      permitted_use: t("Café and light roasting"), tenant_improvement_allowance: m(null), renewal_option: t(null), utilities_paid_by: t("Tenant") } as ExtractionData<"lease">;
    const s = suggestFacts("lease", lease);
    expect(s.find((x) => x.key === "lease.monthly_rent")).toMatchObject({ value: "3350", unit: "USD", page: 2 });
    expect(s.find((x) => x.key === "facility.square_feet")).toMatchObject({ value: "1650", unit: "sq ft" });
    expect(s.some((x) => x.key === "lease.ti_allowance")).toBe(false); // not printed → not suggested
  });
  it("keys history by year and lets quotes choose their target", () => {
    expect(suggestFacts("income_statement", { document_summary: "", notes: [], form: "schedule_c", business_name: t(null), period_start: t(null), period_end: t("2025-12-31"),
      revenue_lines: [], total_revenue: m(1), cost_of_goods_sold: m(null), gross_profit: m(null), expense_lines: [], total_expenses: m(null), net_income: m(null) } as ExtractionData<"income_statement">)[0].key).toBe("history.y2025.revenue");
    const q = suggestFacts("quote", { document_summary: "", notes: [], vendor: t("Diedrich"), quote_date: t(null), valid_until: t(null), purpose: t("Coffee roaster"), lines: [], subtotal: m(null), tax: m(null), total: m(38000) } as ExtractionData<"quote">);
    expect(q[0]).toMatchObject({ key: "funding.coffee_roaster_cost", chooseKey: true, value: "38000" });
  });
  it("builds a person's background from a résumé", () => {
    const p = suggestPerson("resume", { document_summary: "", notes: [], person_name: t("Sam Okafor"), current_title: t("Roaster"),
      positions: [{ title: "Head Roaster", organization: "Allegro Roasting", start: "2014", end: null, summary: null, page: 1 }], education: [], certifications: [{ name: "Q Arabica Grader", page: 1 }] } as ExtractionData<"resume">);
    expect(p?.background).toContain("Head Roaster, Allegro Roasting (2014–present)");
    expect(p?.background).toContain("Q Arabica Grader");
  });
  it("masks SSNs and EINs anywhere in an extraction", () => {
    const out = maskDeep({ notes: ["SSN 123-45-6789 on page 1"], business_name: { value: "EIN 12-3456789", page: 1 } });
    expect(JSON.stringify(out)).not.toContain("123-45-6789");
    expect(JSON.stringify(out)).not.toContain("12-3456789");
  });
});

describe("conflict detection", () => {
  it("ignores formatting and added detail, flags real differences", () => {
    expect(sameValue("1650", "1,650")).toBe(true);
    expect(sameValue("$3,200", "3200")).toBe(true);
    expect(sameValue("3200", "3350")).toBe(false);
    expect(sameValue("218 W. Fourth Street, Bethlehem, PA", "218 W. Fourth Street, Bethlehem, PA 18015")).toBe(true);
    expect(sameValue("218 W. Fourth Street", "220 W. Fourth Street")).toBe(false);
  });
});
