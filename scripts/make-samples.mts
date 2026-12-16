// Generates fictional sample documents for demos and tests into samples/.
// All names, figures and addresses are invented for Harbor Light Coffee Roasters (the seed's
// demo business). Two contain deliberate problems the review screen should catch:
//   - the lease's rent ($3,350) differs from what the owner told the advisor ($3,200)
//   - the build-out quote's line items add up to $61,400 but its subtotal says $62,000
// Run:  npx tsx scripts/make-samples.mts
import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const OUT = new URL("../samples/", import.meta.url).pathname;

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  y: number;
  font: PDFFont;
  bold: PDFFont;
}

async function start(): Promise<Ctx> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, page: doc.addPage([612, 792]), y: 730, font, bold };
}

function text(c: Ctx, s: string, o: { size?: number; bold?: boolean; x?: number; gap?: number } = {}) {
  const size = o.size ?? 10.5;
  c.page.drawText(s, { x: o.x ?? 60, y: c.y, size, font: o.bold ? c.bold : c.font, color: rgb(0.1, 0.1, 0.12) });
  c.y -= o.gap ?? size + 6;
}

function para(c: Ctx, s: string, width = 490) {
  const words = s.split(" ");
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (c.font.widthOfTextAtSize(next, 10.5) > width) {
      text(c, line);
      line = w;
    } else line = next;
  }
  if (line) text(c, line);
  c.y -= 6;
}

function row(c: Ctx, label: string, amount: string, o: { bold?: boolean } = {}) {
  text(c, label, { bold: o.bold, gap: 0 });
  const f = o.bold ? c.bold : c.font;
  c.page.drawText(amount, { x: 552 - f.widthOfTextAtSize(amount, 10.5), y: c.y, size: 10.5, font: f });
  c.y -= 17;
}

function rule(c: Ctx) {
  c.page.drawLine({ start: { x: 60, y: c.y + 8 }, end: { x: 552, y: c.y + 8 }, thickness: 0.6, color: rgb(0.6, 0.6, 0.6) });
  c.y -= 6;
}

function newPage(c: Ctx) {
  c.page = c.doc.addPage([612, 792]);
  c.y = 730;
}

async function save(c: Ctx, name: string) {
  await writeFile(OUT + name, await c.doc.save());
  console.log("wrote samples/" + name);
}

await mkdir(OUT, { recursive: true });

// 1. Lease (2 pages)
{
  const c = await start();
  text(c, "COMMERCIAL LEASE AGREEMENT", { size: 16, bold: true, gap: 26 });
  para(c, "This Lease is made on April 2, 2026 between Fourth Street Properties LLC (\"Landlord\") and Harbor Light Coffee Roasters LLC (\"Tenant\").");
  text(c, "1. Premises", { bold: true });
  para(c, "Landlord leases to Tenant approximately 1,650 rentable square feet at 218 W. Fourth Street, Bethlehem, PA 18015, formerly operated as a bakery.");
  text(c, "2. Term", { bold: true });
  para(c, "The term is sixty (60) months, beginning on May 1, 2026 (the \"Commencement Date\"). Tenant has one option to renew for an additional five (5) years on ninety days' written notice.");
  text(c, "3. Permitted Use", { bold: true });
  para(c, "Tenant may use the Premises as a cafe and for light coffee roasting, retail sale of coffee and related goods, and wholesale coffee operations, and for no other purpose.");
  text(c, "4. Utilities", { bold: true });
  para(c, "Tenant pays all utilities serving the Premises, including electricity, gas, water and sewer.");
  newPage(c);
  text(c, "5. Rent", { bold: true });
  para(c, "Base Rent for the first lease year is $3,350.00 per month, payable in advance on the first day of each month. Base Rent increases by three percent (3%) on each anniversary of the Commencement Date.");
  text(c, "6. Security Deposit", { bold: true });
  para(c, "On signing, Tenant shall deposit $6,700.00 with Landlord as security for Tenant's obligations.");
  text(c, "7. Tenant Improvements", { bold: true });
  para(c, "Tenant accepts the Premises as-is. Landlord provides no improvement allowance.");
  c.y -= 30;
  text(c, "Landlord: Fourth Street Properties LLC        Tenant: Harbor Light Coffee Roasters LLC");
  text(c, "By: ______________________                         By: ______________________");
  await save(c, "harbor-light-lease.pdf");
}

// 2. Build-out quote with a subtotal that doesn't match its lines
{
  const c = await start();
  text(c, "LEHIGH VALLEY BUILDERS INC.", { size: 15, bold: true, gap: 18 });
  text(c, "Estimate #2026-114     Date: March 18, 2026     Valid until: May 31, 2026", { gap: 24 });
  text(c, "Prepared for: Harbor Light Coffee Roasters LLC, 218 W. Fourth Street, Bethlehem, PA", { gap: 24 });
  text(c, "Scope: build-out of cafe space and roasting area", { bold: true, gap: 22 });
  for (const [l, a] of [
    ["Demolition and disposal", "$4,800.00"],
    ["Framing, drywall and finishes", "$14,200.00"],
    ["Electrical (incl. 240V roaster circuit)", "$11,600.00"],
    ["Plumbing (sinks, floor drain, water line)", "$9,400.00"],
    ["Roaster ventilation and afterburner duct", "$8,900.00"],
    ["Counters, service bar and millwork", "$7,300.00"],
    ["Flooring", "$5,200.00"],
  ]) row(c, l, a);
  rule(c);
  row(c, "Subtotal", "$62,000.00", { bold: true });
  row(c, "Sales tax", "Exempt (labor)");
  row(c, "Total", "$62,000.00", { bold: true });
  c.y -= 20;
  para(c, "This is an estimate based on a site visit on March 12, 2026. Permit fees are excluded. Pricing is held through the date above.");
  await save(c, "buildout-estimate-lehigh-valley-builders.pdf");
}

// 3. Roaster quote (adds up)
{
  const c = await start();
  text(c, "DIEDRICH ROASTERS - QUOTATION", { size: 15, bold: true, gap: 18 });
  text(c, "Quote Q-88231     March 4, 2026", { gap: 24 });
  text(c, "Customer: Harbor Light Coffee Roasters LLC (Sam Okafor)", { gap: 24 });
  row(c, "IR-12 coffee roaster, 12 kg batch, natural gas", "$33,900.00");
  row(c, "Catalytic afterburner", "$2,450.00");
  row(c, "Freight and liftgate delivery", "$1,050.00");
  row(c, "Installation and operator training (1 day)", "$600.00");
  rule(c);
  row(c, "Total", "$38,000.00", { bold: true });
  c.y -= 16;
  para(c, "Lead time 10-12 weeks from deposit. 50% deposit due with order.");
  await save(c, "roaster-quote-diedrich.pdf");
}

// 4. Résumé
{
  const c = await start();
  text(c, "SAM OKAFOR", { size: 18, bold: true, gap: 18 });
  text(c, "Commercial coffee roaster - Allentown, PA", { gap: 26 });
  text(c, "EXPERIENCE", { bold: true });
  text(c, "Head Roaster, Allegro Roasting, Allentown PA - 2018 to present", { bold: true });
  para(c, "Run production roasting of about 2,000 lb per week across three roasters; build roast profiles for 14 single origins; manage green coffee purchasing and quality control.");
  text(c, "Roaster, Allegro Roasting - 2014 to 2018", { bold: true });
  para(c, "Production roasting, cupping and packaging; trained four new roasters.");
  text(c, "EDUCATION", { bold: true });
  text(c, "A.A.S. Culinary Arts, Northampton Community College, 2013", { gap: 22 });
  text(c, "CERTIFICATIONS", { bold: true });
  text(c, "Q Arabica Grader (Coffee Quality Institute), 2019");
  text(c, "SCA Roasting Professional, 2017");
  await save(c, "sam-okafor-resume.pdf");
}

// 5. Profit & loss for the owners' 2025 pop-up cart (ties out)
{
  const c = await start();
  text(c, "Harbor Light Coffee (farmers-market cart)", { size: 14, bold: true, gap: 18 });
  text(c, "Profit & Loss - January 1 through December 31, 2025", { gap: 26 });
  text(c, "Income", { bold: true });
  row(c, "Coffee and drink sales", "38,420");
  row(c, "Retail bean sales", "6,880");
  row(c, "Total income", "45,300", { bold: true });
  row(c, "Cost of goods sold", "15,100");
  row(c, "Gross profit", "30,200", { bold: true });
  c.y -= 6;
  text(c, "Expenses", { bold: true });
  for (const [l, a] of [["Market stall fees", "4,200"], ["Equipment rental", "3,600"], ["Supplies", "2,950"], ["Insurance", "1,150"], ["Vehicle and fuel", "1,900"], ["Marketing", "700"]]) row(c, l, a);
  row(c, "Total expenses", "14,500", { bold: true });
  rule(c);
  row(c, "Net income", "15,700", { bold: true });
  await save(c, "popup-cart-pnl-2025.pdf");
}
