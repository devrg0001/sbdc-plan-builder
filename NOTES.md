# NOTES: decisions and open questions

Newest first within each section. Dates are absolute.

## Decisions

### 2026-12-16 (Stage 2)
- **Stack:** Next.js 16.5 (App Router, TypeScript), Postgres + Prisma 7.10, Auth.js v5 (beta.32: the App Router line; v4 is legacy). Job queue (pg-boss) arrives with the first background job in stage 4.
- **Auth:** magic-link email plus optional Google (enabled only when `AUTH_GOOGLE_*` is set). Sessions are database sessions (revocable, 8-hour max). Roles are stored on `User` in our DB, one role per user. Self-registered users join `DEFAULT_ORG_SLUG` as **OWNER**; only an admin can promote someone to counselor or admin, and admins can't change their own role.
- **Dev email:** with `EMAIL_SERVER` unset, sign-in links go to a `DevMail` table shown at `/dev/mailbox`. That page 404s in production, and production refuses to send without SMTP.
- **No Docker on this Mac:** dev Postgres runs through `embedded-postgres` (real Postgres binaries installed from npm into `node_modules`) on port 5433. Production uses any Postgres via `DATABASE_URL`. Hosting is deliberately undecided; nothing so far is host-specific.
- **cacheComponents off:** the scaffold turned on Next 16's Cache Components. Nearly every page here is per-user and tenant-scoped, so it adds Suspense and session-caching rules without benefit. Revisit for public pages only.
- **`authInterrupts` (experimental) on:** used for `forbidden()` → proper 403 pages on role checks.
- **Tenant isolation:** enforced in one data-access layer (`src/lib/dal.ts` → `src/lib/scope.ts`). Every business/plan query is intersected with the user's org plus role rule (owner → member of, counselor → assigned, admin → whole org). A plan you can't access returns **404**, not 403, so its existence isn't revealed. Counselor and admin plan views are written to `AuditLog`.
- **Plan state is structured.** Schema: `Plan → PlanSection → PlanItem` (one per rubric item, status MISSING/IN_PROGRESS/DRAFTED/CONFIRMED/NOT_APPLICABLE), plus `Fact` (every name/figure/date, with status NEEDED/PROPOSED/CONFIRMED/REJECTED and a source link to a document page or citation). `ChatMessage` is a log only.
- **Rubric transcription:** `src/rubric/lending.ts` has all **49** checklist items verbatim across the 12 scored sections (a unit test asserts this). It also has 6 `SBA_PRACTICE` items in a supplementary "Financial Statements" section: opening balance sheet, income statement, cash flow, break-even, DSCR, appendix. These count toward completeness but aren't on the scoring sheet. `Structure` items are counselor-scored and excluded from owner completion.
- **Investor rubric:** `src/rubric/investor.ts` has the profile header + 16 profile fields (output `profile`), 14 deck topics in template order (output `deck`), and 3 optional summary-slide topics. Manufacturing is marked `appliesWhen: product_business`.
- **Completion %:** confirmed items count 1 and drafted count ½, over required, applicable, owner-facing items.
- **Counselor scoring:** Met / Partial / Not met plus a comment per rubric item (`RubricScore`).
- **Project location:** `~/Desktop/sbdc-plan-builder`, its own git repo. (`~/Desktop` itself is a git repo that also tracks HealthAI; this repo is nested inside it as an untracked folder, and nothing is added to the Desktop repo.)
- **Dependency notes:** `nodemailer` is pinned to ^8 (Auth.js peer range); `@types/node` is ^22 (Vitest peer range).

### Requirement noted 2026-12-16: pitch deck design (for Stage 8)
The owner stressed that the generated deck must look **far more polished and professional than `Investor Pitch Template.pptx`**. That file is a plain content outline with default styling. We take only its **topic order and prompts**, never its look. The Stage 8 bar:
- A real design system: 16:9 on a 12-column grid with fixed margins; one deep neutral (navy/charcoal) plus one accent (from the uploaded logo if there is one, otherwise a tasteful default); one modern sans family with a strict type scale (no body text under 18pt; at most 6 lines per slide).
- Headlines that state the takeaway, not the topic.
- A purpose-built layout per content type: title, big-number stat, two-column comparison, competitor matrix, timeline, use-of-funds chart, financial chart, team grid. Charts are native and editable, drawn from the financial model.
- A subtle footer, generous white space, no clip art or stock gimmicks, speaker notes on every slide.
- **Visual QA loop:** render every slide to PNG and inspect it for overflow, overlap, alignment and contrast before calling the deck done. Compare against a quality reference (a professional investor deck), not against the template.
- The same standard applies to the DOCX/PDF plan (Stage 6): typography and tables a loan officer takes seriously.

## Deferred / known gaps
- **Postgres row-level security:** PLAN.md calls for RLS as a backstop to the DAL. It isn't implemented yet, because it needs per-request `SET LOCAL` of the user's org and role inside a transaction, which affects how every query is issued. Planned alongside stage 4 (documents) and before any real data. Until then, isolation rests on the DAL alone, with unit tests on the scope rules.
- **File storage/encryption:** `FILE_ENCRYPTION_KEY` is reserved; the storage interface (local AES-GCM in dev, S3 + KMS in prod, signed URLs) lands in stage 4.
- **Intake wizard / "Start a new plan":** stage 3 (the button is shown disabled).
- **Data deletion and retention job:** the schema supports cascades and `Organization.retentionDays`; the jobs and UI come later.
- **Rate limiting on magic-link requests:** add before deployment.

## Open questions (for the SBDC)
- Q2. Multiple businesses per owner and co-owners: supported in the schema (`BusinessMember`). Confirm this is wanted.
- Q3. Industry benchmark source for margin sanity checks (RMA?), or a seeded approximate table built from Census/BLS?
- Q4. Default loan rate and term for DSCR (typical SBA 7(a) values, editable)?
- Q5. Include the pitch template's summary-slide topics (Brands & GTM, Pipeline & Infrastructure, IP) as optional slides? Currently seeded as optional items.
- Q6. Census and BLS API keys (free) are needed by stage 7.
- Q7. Default data retention? The seed uses 730 days after inactivity as a placeholder.
- ~~Q1. Scoring scale~~: resolved, Met / Partial / Not met.
