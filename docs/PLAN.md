# SBDC Business Plan Builder: Stage 1 Plan (for approval)

Status: **approved 2026-12-16**. Stage 2 complete; see NOTES.md for decisions since.
Sources read: every file in `/templates`: the rubric checklist, Finestkind (retail), Rachel's Clubhouse (service), the early-stage equity profile, and the investor pitch template (18 slides).

---

## 1. What the templates tell us

| Template | What it drives |
|---|---|
| Rubric (`Business Plan Outline and Checklist`) | 12 scored sections, **49 checklist items**, with a Comments column. This is the lending track's source of truth. |
| Finestkind / Rachel's Clubhouse | The target voice: plain, specific, short paragraphs, first-person-plural business writing, ~1,400 words of narrative. A Sources & Uses table that balances to the dollar. Finestkind adds an opening-day balance sheet, cash flow, income statement and break-even to its TOC. |
| Early-stage profile | A header plus 16 fixed labelled fields (Venture Concept, Background, Team, Technology, Targeted Markets, Competition, Product Line, Commercialization, Forecast Results (5-yr table), Achievements, Founder Funding, Non-Founder Funding, Financial Req'ts & Deal Structure, Exit Plan, Use of Proceeds, Outside Advisors), each with a one-line prompt. Three pages at most. |
| Pitch template | 15 topic slides. Its "Summary of Points" slide also lists **Brands & Go-to-Market, Pipeline & Infrastructure, Intellectual Property**, but the deck has no slides for those (see open question Q5). The Manufacturing slide says it is for product businesses only. |

Things I noticed that shape the design:
- The rubric never mentions the opening-day balance sheet, break-even or DSCR, but Finestkind includes them and your spec asks for them. I'll track them as **supplementary items** (`origin: "sba_practice"`) that count toward completeness and don't appear on the scoring sheet.
- The samples have sections the rubric doesn't name (Personnel, Description of the Product). I'll map them to the rubric items they satisfy: Personnel → "Operations detailed (staffing model)", Product → "Products/services described" and "Product/Service menu, prices". Export follows **rubric order**, with sample-style headings.
- Some rubric items are satisfied by the system rather than by the owner: TOC page numbers come from the export engine, and all of "Structure" (spelling, concise paragraphs) is judged by the counselor. Each item therefore records *who or what can satisfy it*.

---

## 2. Rubric → data model mapping

Every checklist line becomes a seeded `RubricItem`. Each item has a `satisfiedBy` (how it gets filled) and `requiredFacts` (the specific facts that must be confirmed before it can reach `confirmed`).

| # | Section | Items | Main `satisfiedBy` |
|---|---|---|---|
| 1 | Cover Page | business name · logo (optional) · owner names · date | owner_input, export |
| 2 | Table of Contents | each major section · page numbers · organized/neat | export (auto-confirmed) |
| 3 | Executive Summary | owners stated · brief description · purpose/financing request · use-of-funds breakdown | derived (from sections 4, 6, 10) |
| 4 | Business Description | contact info · legal form (specific) · history · products/services · menu & prices · operations (hours, staffing) · geographic reach | owner_input, upload |
| 5 | Location Analysis | facility (address, hours, zoning) · advantages/disadvantages · nearby businesses/neighborhoods · rents/costs | owner_input, research, upload (lease) |
| 6 | Management Team | owner backgrounds · industry experience · roles · support structure (attorney, accountant, banker) | owner_input, upload (resumes) |
| 7 | Market Analysis | industry background · growth/trends · challenges · target market · customer profiles (age, income, edu, geo) · regulations/licenses | research (+ owner confirms) |
| 8 | Competitor Analysis | 3–4 competitors + background · pros/cons each · competitive advantage | research → owner confirms |
| 9 | Marketing | strategy · channels in detail · fit to target customers | owner_input |
| 10 | Financial Section | startup costs · sources of funding · loan + owner contribution | financial_model |
| 11 | Financial Projections | Y1 monthly · Y2–3 monthly/quarterly/annual · assumptions | financial_model |
| 12 | Structure | headings · concise paragraphs · business style · typos · grammar | counselor_review (+ automated lint hints) |
| — | Supplementary | opening-day balance sheet · break-even · debt service & DSCR · appendix/citations | financial_model, export |

**Item status:** `missing → in_progress → drafted → confirmed`, plus `not_applicable` (owner gives a reason; the counselor can see it).
An item becomes `drafted` once the section draft covers it. It becomes `confirmed` only when every `requiredFact` is confirmed **and** the owner has approved the section text.

The investor track has its own rubric set, seeded the same way: profile header + 16 profile fields, 14 deck topics, and 3 optional summary-slide topics, mapped to shared facts. Team, competitors and financials are entered once and used by both tracks.

### Core entities (Postgres, Prisma)

```
Organization (SBDC center = tenant) ─┬─ User (role: owner | counselor | admin)
                                     └─ CounselorAssignment (counselor ↔ business)
Business (intake: name, stage, NAICS, location, legal form)
 └─ Plan (track: LENDING | INVESTOR, rubricVersion, status)
     ├─ PlanSection (rubricSection, draft (structured rich text), approvedAt)
     │    └─ PlanItem (rubricItem, status, naReason)
     ├─ Fact  ← the atomic unit of truth
     │    key ("lease.monthly_rent"), value(JSON), unit, status (needed | proposed | confirmed | rejected)
     │    source: owner | document(DocumentPage) | research(Citation) | derived(formula)
     ├─ Person (owner/manager/employee/advisor: name, role, background, wage, hours, ownership %)
     ├─ Competitor (name, location, background, pros[], cons[], citations[], confirmed)
     ├─ Citation (url, publisher, title, retrievedAt, snippet)
     ├─ Document → DocumentPage → Extraction (typed JSON, validation results, review status)
     ├─ FinancialModel (versioned assumptions JSON, each assumption → Fact; cached outputs)
     ├─ ChatMessage (log only; never read as plan state)
     ├─ Comment (section, author) · RubricScore (item, score, comment)
     └─ ExportJob
AuditLog (actor, action, document, ip, at)   RetentionPolicy (per org)
```

**How drafts avoid invented numbers:** draft text refers to facts with inline tokens (`{{fact:lease.monthly_rent}}`) instead of literal figures. If a fact is still `needed`, the token renders as `[CONFIRM: monthly rent]` and also appears in the "Needs your input" list. Changing a figure updates every section that uses it. Before export, the plan is scanned for unresolved tokens, and the export warns about each one.

---

## 3. Architecture

```
Next.js (App Router, TS) ── UI + API routes (streaming chat via SSE)
        │
        ├── Postgres (Prisma): plan state, facts, audit log
        ├── Object storage (S3-compatible, SSE-KMS, private, signed URLs)
        ├── Job queue: pg-boss (runs on Postgres, so no Redis)
        │      └── Worker container: extraction, research, exports, LibreOffice (DOCX→PDF, PPTX→PNG previews)
        └── packages/
             ├── rubric/      seed data + types
             ├── finance/     pure TS financial engine (100% unit-tested)
             ├── exporters/   docx (`docx`), xlsx (`exceljs`, live formulas), pptx (`pptxgenjs`)
             ├── research/    pluggable providers: Census ACS, CBP, BLS, SBA size stds, (Places later)
             └── prompts/     version-controlled: per-track system, per-section drafting (with sample excerpt), per-doc-type extraction
```

**Claude usage** (I checked the current API reference):
- Model `claude-opus-5-5`, streamed, adaptive thinking. Effort is set per route: interview `medium`, drafting `high`, classification `low`. Server-side refusal `fallbacks` are on.
- **Interview:** a tool-use loop where the model calls *our* tools (`propose_fact`, `request_owner_input`, `update_section_draft`, `run_research`, `flag_inconsistency`). Tools are `strict: true`. This model doesn't allow forced `tool_choice`, so the prompt steers tool use and we validate every call.
- **Extraction:** PDF/image document blocks, with typed output via `output_config.format` (JSON schema per document type). Claude reads scanned PDFs directly, so OCR comes free for most uploads. Sums are cross-checked in code, and each figure keeps its document and page. (Citations and structured output can't be combined in one call, so page references come from a per-field `page` property in the schema.)
- **Research:** server-side `web_search_20260209` for trends, regulations and competitor background; structured public APIs for numbers. A redaction pass strips names, SSNs/EINs, addresses and owner details from every query before it leaves the server.

**Financial engine:** pure functions take assumptions and return statements: startup costs, sources & uses (must balance or it's an error), opening balance sheet, Y1 monthly P&L and cash flow, Y2–3, break-even, amortization, DSCR. Investor track: 5-yr forecast, use of proceeds, pre-money/equity math. Sanity checks: gross margin against an industry benchmark table, revenue per employee, implied customers per day, negative cash months. The XLSX exporter writes the *same* formulas into Excel against an Assumptions tab, and tests check that Excel recalculation matches the engine.

---

## 4. Screens

1. **Sign in / sign up / invite acceptance**
2. **Owner home**: my plans, "start new plan"
3. **Intake wizard**: name, stage, industry → NAICS suggestion, location, legal form, track
4. **Plan workspace** (main screen, three panes):
   - left: rubric progress (sections → items with missing/drafted/confirmed, "needs input" count)
   - centre: chat with the advisor
   - right: live section draft (inline edit; placeholders highlighted; citations hoverable)
5. **Needs-your-input list**: every open fact, answerable inline
6. **Documents**: upload, processing status, classification
7. **Extraction review**: PDF page on the left, extracted figures on the right; confirm, edit or reject; failed totals flagged
8. **Research & competitors**: citations list, competitor cards (accept, edit, add your own)
9. **Financials**: assumptions form, statements, sanity-check warnings, charts, download XLSX
10. **Exports**: plan DOCX/PDF, one-page summary, XLSX, (investor) profile and deck with slide previews; warnings for unresolved placeholders
11. **Counselor dashboard**: client list, completion %, open placeholders, last activity
12. **Counselor plan review**: read-only plan, comments per section, rubric scoring sheet (score + Comments column)
13. **Admin**: users, counselor assignments, retention policy, audit log viewer
14. **Account / privacy**: delete my data, download my data

A disclaimer banner ("planning aid, not legal, tax or financial advice") appears in the workspace and on every export.

---

## 5. Security baseline (built in from stage 2, not added later)
- TLS everywhere; Postgres and object storage encrypted at rest; per-org KMS key for documents.
- Row-level tenant checks in one data-access layer (every query is scoped by org plus role/assignment), backed by Postgres RLS.
- Documents are served only through short-lived signed URLs; every view or download is written to AuditLog.
- SSN/EIN detection masks values in the UI and in prompts that don't need them; nothing personal goes into web search.
- Deletion cascade (data plus blobs) and a configurable retention job.
- Secrets live only on the server; the Anthropic key is never sent to the browser.

---

## 6a. Decisions made (2026-12-16)
- **Stack:** Next.js + TypeScript, Postgres + Prisma, pg-boss.
- **Auth:** Auth.js (magic link + Google), roles in our DB.
- **Hosting:** decided later. Build locally on Docker (Postgres + MinIO for S3-compatible storage) and keep it portable.
- **Location:** `~/Desktop/sbdc-plan-builder`, its own git repo (not inside the Desktop-wide repo's tracked files).
- **Counselor scoring:** Met / Partial / Not met + comment per rubric item (resolves Q1).

## 6. Decisions I needed from you (expensive to reverse)

| # | Decision | My recommendation | Alternatives |
|---|---|---|---|
| D1 | Stack | **Next.js + TypeScript + Postgres/Prisma + pg-boss** | Python/FastAPI backend (better docx/pptx libs, but two languages) |
| D2 | Auth | **Auth.js (self-hosted, email magic link + Google), roles in our DB** | Clerk (faster, nicer org/invite UI, paid, data leaves us), university SSO later via SAML |
| D3 | Database host | **Postgres 16** locally via Docker; managed in prod (RDS or Neon) | Supabase (bundles auth + storage + RLS) |
| D4 | Hosting | **AWS** (ECS/Fargate for web + worker, RDS, S3 + KMS): the strongest story for tax documents | Vercel + Neon + S3 (simplest, but the LibreOffice worker still needs a container host such as Fly/Render) |
| D5 | Project location | **New folder `~/Desktop/sbdc-plan-builder` with its own git repo**. Your current git repo is your *entire Desktop*, which also tracks HealthAI; I'd rather not build inside it. | Somewhere else you name |

## 7. Open questions (recorded in NOTES.md once the repo exists)
- Q1. Rubric scoring scale: the sheet has only checkboxes and Comments. Should a counselor score items as met / partially met / not met, or use a numeric scale?
- Q2. Can one owner have several businesses/plans, and can a plan have several co-owners with logins? (I plan to support both.)
- Q3. Industry benchmarks for margin sanity checks: is there a source the SBDC already uses (e.g. RMA)? Otherwise I'll ship a small seeded table derived from Census/BLS data and label it as approximate.
- Q4. Loan defaults (rate, term) for DSCR: should these be SBA 7(a) typical values that the owner or counselor can edit?
- Q5. The pitch template's summary slide lists Brands & GTM, Pipeline & Infrastructure, and IP with no matching slides. Include them as optional slides, or leave them out?
- Q6. Census and BLS API keys are free; I'll need you to register for them (stage 7).
- Q7. Data retention default (e.g. delete 2 years after plan inactivity)?

## 8. Build order (as you specified), with what I'll show at each stage
2. Scaffold + auth + schema + rubric seed → log in as owner/counselor/admin; seeded rubric visible.
3. Lending interview end-to-end with a fake business → chat drafts sections, progress panel updates, placeholders tracked.
4. Upload + extraction + review → upload a sample P&L/Schedule C, confirm figures, see them in the facts list.
5. Financial engine + XLSX → open the workbook in Excel and change an input.
6. DOCX/PDF export → side by side with Finestkind.
7. Research with citations.
8. Investor track: profile + deck with PNG preview review loop.
9. Counselor dashboard.
10. Tests: finance unit tests + Finestkind end-to-end.
