/**
 * Smoke test for spreadsheet uploads: builds a fictional QuickBooks-style Profit and Loss as .xlsx,
 * uploads it as the demo owner to the Harbor Light simulation plan, and waits for the worker to
 * extract it. Needs the worker running and ANTHROPIC_API_KEY set. Run: npx tsx --conditions=react-server scripts/smoke-upload.mts
 */
import "dotenv/config";
import ExcelJS from "exceljs";
import { prisma, enterTenantForScript } from "@/lib/db";
import { createHash } from "node:crypto";
import { enqueue } from "@/lib/jobs";
import { blobStore, newStorageKey } from "@/lib/storage";
import { sniffMime, countPages, isTextual } from "@/lib/extraction/files";
import { documentText } from "@/lib/extraction/convert";

const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@demo-sbdc.test" } });
enterTenantForScript(owner.orgId!);
const plan = await prisma.plan.findFirstOrThrow({ where: { business: { name: "Harbor Light Coffee Roasters (simulation)" } } });

const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Profit and Loss");
const rows: (string | number | null)[][] = [
  ["Harbor Light Coffee Roasters (fictional demo)"],
  ["Profit and Loss"],
  ["January - December 2025"],
  [],
  [null, "Total"],
  ["Income"],
  ["   Coffee & espresso sales", 286400 + Math.round(Math.random() * 100)],
  ["   Retail bean sales", 41200],
  ["Total Income", { formula: "B7+B8" } as never],
  ["Cost of Goods Sold"],
  ["   Green coffee & supplies", 98700],
  ["Total Cost of Goods Sold", { formula: "B11" } as never],
  ["Gross Profit", { formula: "B9-B12" } as never],
  ["Expenses"],
  ["   Payroll", 121500],
  ["   Rent", 40200],
  ["   Utilities", 9800],
  ["Total Expenses", { formula: "SUM(B15:B17)" } as never],
  ["Net Income", { formula: "B13-B18" } as never],
  [],
  ["Accrual Basis  Tuesday, January 13, 2026 09:12 AM GMT-05:00"],
];
rows.forEach((r) => ws.addRow(r));
// exceljs doesn't compute formulas; store the cached results a real QuickBooks export would carry.
const v = (r: number) => ws.getCell(`B${r}`).value as number;
const set = (r: number, f: string, result: number) => (ws.getCell(`B${r}`).value = { formula: f, result });
set(9, "B7+B8", v(7) + v(8));
set(12, "B11", v(11));
set(13, "B9-B12", v(7) + v(8) - v(11));
set(18, "SUM(B15:B17)", v(15) + v(16) + v(17));
set(19, "B13-B18", v(7) + v(8) - v(11) - (v(15) + v(16) + v(17)));
const bytes = Buffer.from(await wb.xlsx.writeBuffer());

// The same steps as uploadDocument (which can't be imported outside Next.js).
const mime = await sniffMime(bytes);
if (!mime || !isTextual(mime)) throw new Error(`sniffed ${mime}`);
console.log("sniffed", mime, "pages", await countPages(bytes, mime));
console.log((await documentText(bytes, mime)).slice(0, 400));
const storageKey = newStorageKey();
await blobStore().put(storageKey, bytes);
const { id } = await prisma.document.create({
  data: { businessId: plan.businessId, uploadedById: owner.id, filename: "QuickBooks P&L 2025.xlsx", mimeType: mime, sizeBytes: bytes.length, storageKey,
    sha256: createHash("sha256").update(bytes).digest("hex"), pageCount: null, status: "PROCESSING" },
});
await enqueue(owner.orgId!, "extract_document", { documentId: id, planId: plan.id });
console.log("uploaded", id);
for (let i = 0; i < 90; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const d = await prisma.document.findUniqueOrThrow({ where: { id }, include: { extractions: { orderBy: { createdAt: "desc" }, take: 1 } } });
  if (d.status !== "PROCESSING" && d.status !== "UPLOADED") {
    const x = d.extractions[0];
    console.log("status", d.status, d.error ?? "");
    if (x) console.log(JSON.stringify({ docType: x.docType, validation: x.validation, data: x.data }, null, 1).slice(0, 3500));
    break;
  }
}
await prisma.$disconnect();
