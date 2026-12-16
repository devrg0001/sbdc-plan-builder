# NOTES: decisions and open questions

Newest first within each section. Dates are absolute.

## Decisions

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
- ~~Q1. Scoring scale~~: resolved, Met / Partial / Not met.
