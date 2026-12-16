# NOTES: decisions and open questions

Newest first within each section. Dates are absolute.

## Decisions

### 2026-12-16 (Stage 4)
- **Own job queue, not pg-boss.** A `Job` table claimed with `FOR UPDATE SKIP LOCKED` (`src/lib/jobs.ts`), run by a separate worker process (`npm run worker`). pg-boss creates and owns its own schema, which clashes with the locked-down app role under RLS, and one job type doesn't need its features. 3 attempts, backoff of 30 s then 60 s, stale locks requeued. Errors are either retryable (API or network) or permanent (unreadable file); owners see a plain message.
- **Postgres row-level security is on** as a backstop to the DAL. There are two roles: the app connects as `sbdc_app` (`DATABASE_URL`: no superuser, no BYPASSRLS), and migrations, the seed and the worker's queue claim use `sbdc` (`DATABASE_ADMIN_URL`). Each tenant table has ENABLE + FORCE RLS and a `tenant_isolation` policy that filters on `app.org_id`. Code sets that value through `withTenant(orgId, fn)`: an AsyncLocalStorage plus a Prisma query hook that wraps each operation in a transaction starting with `set_config('app.org_id', …, true)`. With no tenant set, a query sees no rows. Exempt tables: `User`, `AuditLog`, `Organization`, the auth tables and `DevMail`. **Any new table holding tenant data needs RLS and a policy.** `npm run rls:check` (32 checks) fails if a table with a `planId`/`businessId`/`documentId`/`orgId` column doesn't have RLS enabled and forced. A table with RLS on but no policy fails closed: the app sees no rows.
- **RLS pitfalls found in the demo** (each now has a check or a comment):
  1. Prisma queries are lazy. A query returned un-awaited from `withTenant` runs after the context has ended and sees nothing. `withTenant` therefore awaits inside the context.
  2. The tenant store must be a `globalThis` singleton, because Next bundles route handlers and pages separately.
  3. Timestamps are stored as UTC without a time zone, so raw SQL must compare against `now() AT TIME ZONE 'UTC'`. Otherwise jobs never come due on a non-UTC machine.
- **Known warning:** pg prints a deprecation ("client.query() when the client is already executing a query") because of the batch transaction RLS uses. It is harmless, and Prisma's adapter will need to address it before pg 9.
- **Encrypted storage.** Envelope encryption: each file gets a random data key (AES-256-GCM), and that key is wrapped with `FILE_ENCRYPTION_KEY`. Blobs are written to `.data/files` with modes 0700 for folders and 0600 for files. The format is versioned (`SBDC1` header), so the key can be rotated later. Production uses S3 (SSE-KMS) behind the same `BlobStore` interface; that is deferred until hosting is chosen (`STORAGE_DRIVER=s3` throws until then).
- **Signed links.** Documents are never served from a public path. `/api/documents/:id/file` needs an HMAC link (key derived from `AUTH_SECRET` via HKDF) bound to the document, the user and an expiry 5 minutes out. It also rechecks scope. The response is `no-store` + `nosniff`, and every view is written to `AuditLog` (`document.view`).
- **Uploads:** the file type is detected from its bytes (PDF/PNG/JPEG/WebP), with a 25 MB / 100-page limit. Encrypted or broken PDFs are rejected up front. Duplicates are detected by sha256 per business.
- **Extraction:** if the owner chose "let us figure it out", a cheap classification call runs first (effort low); a declared type skips it. A typed extraction follows: structured output with a Zod schema per document type, adaptive thinking, effort medium, and the PDF sent as a document block. **Every field carries the page it came from** as part of the schema, so the review screen can jump the viewer to it. Extractions record their prompt version.
- **Never trust the model's arithmetic:** code checks sums and equalities (revenue lines vs total, gross profit, net income, assets = liabilities + equity, quote lines vs total, bank balance roll-forward, page numbers in range), with a $1 tolerance. In the demo it flagged a build-out estimate whose lines total $61,400 against a printed $62,000.
- **Review before anything enters the plan.** Extracted values become fact *suggestions*. The owner ticks, edits or unticks each one next to the source page, and only confirmed rows are written. Unchanged values are saved with source `DOCUMENT` and a link to the page; edited ones with source `OWNER`. A suggestion that differs from a fact the plan already has shows the old value. A quote total that matches an existing dollar figure is pre-linked to it, and the owner can pick another figure or make a new one. Résumés become a person entry with a chosen role.
- **Masking:** SSNs and EINs in extracted text are masked before they are stored (`maskDeep`).
- **The advisor knows about documents:** the plan-state note marks facts that came from an uploaded document, and the prompt suggests uploads where a document beats typing.
- **Dev logs stay out of the project root.** A log file in the root made Turbopack reload in a loop (20,000+ requests). The worker logs to `.data/logs/`, which is gitignored.

### 2026-12-16 (Stage 3)
- **Advisor loop:** a hand-written streaming tool loop (`src/lib/advisor/engine.ts`) rather than the SDK tool runner. Every assistant message and tool result has to be persisted verbatim (thinking included) between HTTP requests, tool calls write to the DB inside the plan's scope, and the UI needs typed activity events. Model `claude-opus-5-5`, adaptive thinking, effort `medium`, prompt caching, at most 10 tool rounds per turn, one turn in flight per plan.
- **Server-side fallbacks are on** (`fallbacks: "default"`). If the primary model declines a request, the API retries on its fallback model, and we store the reply as usual.
- **Plan state goes to the model as a note, not as history.** Before each turn the server appends a `<plan_state>` system note: section, item statuses, facts (masked), people and the section guide. The DB is the source of truth, and the chat log is append-only.
- **Drafts never contain literal figures.** Advisor drafts reference facts as `{{fact:key}}` tokens. The server rejects any advisor draft that has a $ amount, a percentage, a phone number, a sq ft figure or an unknown token. Unconfirmed facts render as `[CONFIRM: ...]` chips. An item is confirmed only when its section is approved, its required facts are confirmed and no tokens are left unresolved.
- **Prompt/tool deploys don't break existing chats.** On Opus 5.5 a stored thinking block is only valid with the exact system prompt, tools and earlier messages it was produced under. This came up in the demo: editing `system.md` made the next turn fail ("bound to a different conversation"). Each assistant turn now stores a binding hash (model + system prompt + tools). On replay, thinking is removed from every turn up to the last one with a different hash: removal from the front of the history is allowed, and the stored rows are never edited. The request also sets `prefix_mismatch_behavior: "drop_block"` (beta `thinking-binding-controls-2026-08-01`) as a safety net, and logs any drops.
- **A failed turn can't poison the chat.** A state note with no advisor reply after it (the turn errored) is skipped on replay, by the same rule every time. Owners see a plain error message that stays visible until they send again; API details go to the server log.
- **Proposed facts never overwrite confirmed ones.** Only the owner can confirm, change or reject a fact.
- **Chat is owner-only.** Counselors and admins see the workspace read-only (and the view is audited).
- **SSNs/EINs are masked** before any owner text is stored or sent to the model (`src/lib/redact.ts`).
- **NAICS suggestions** from the intake form send only the one-line industry description (structured output). They are suggestions; validating them against the Census NAICS list comes in stage 7.
- **Export-only rubric items** (all `satisfiedBy` = EXPORT, e.g. cover page, table of contents) are produced by the exporter and don't count toward progress.
- **Investor intake is disabled** until stage 8.

### 2026-12-16 (Stage 2)
- **Stack:** Next.js 16.5 (App Router, TypeScript), Postgres + Prisma 7.10, Auth.js v5 (beta.32: the App Router line; v4 is legacy). (Job queue: see Stage 4, our own instead of pg-boss.)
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
- **S3 + KMS storage driver:** written when hosting is chosen; local encrypted storage only for now.
- **Malware scanning of uploads:** not done. Files are never executed or served inline as HTML (they go out as `nosniff` with their detected type only), but add a scanner (e.g. ClamAV) before production.
- **Scanned/photo documents:** the model reads them, but there is no OCR confidence score; low-quality scans rely on the owner's review.
- **Long chats:** the history and state notes grow without bound. Add context compaction (or clearing old state notes) before real use.
- **Financial engine:** drafts never contain totals; projections, break-even and DSCR come in stage 5. In the simulated run, the advisor did sanity-check arithmetic in chat (loan + cash vs listed uses, a $76,600 unexplained gap). It was correct, and the prompt asks for it. In stage 5, give the advisor an engine-backed calculation tool so those checks come from code too.
- **Simulated run (2026-12-16):** 24 turns, 8 sections drafted and approved, 67 facts confirmed, invention check passed (no confirmed figure the owner didn't say). Fixed afterwards: doubled units ("9 years years"); the prompt now requires one figure per fact.
- **Data deletion and retention job:** the schema supports cascades and `Organization.retentionDays`; the jobs and UI come later.
- **Rate limiting on magic-link requests:** add before deployment.

## Open questions (for the SBDC)
- Q2. Multiple businesses per owner and co-owners: supported in the schema (`BusinessMember`). Confirm this is wanted.
- Q3. Industry benchmark source for margin sanity checks (RMA?), or a seeded approximate table built from Census/BLS?
- Q4. Default loan rate and term for DSCR (typical SBA 7(a) values, editable)?
- Q5. Include the pitch template's summary-slide topics (Brands & GTM, Pipeline & Infrastructure, IP) as optional slides? Currently seeded as optional items.
- Q6. Census and BLS API keys (free) are needed by stage 7.
- Q7. Default data retention? The seed uses 730 days after inactivity as a placeholder.
- Q8. Tax returns and bank statements go to the Anthropic API for extraction. Does the SBDC need a data-processing agreement (zero data retention) before real client documents are uploaded?
- ~~Q1. Scoring scale~~: resolved, Met / Partial / Not met.
