# SBDC Business Plan Builder

Small-business owners build a lender-ready business plan (or an investor profile and pitch) through a guided chat with an AI advisor, working section by section against the SBDC's rubric. Their SBDC counselor reviews the result.

> This tool is a planning aid. It is not legal, tax or financial advice.

- **Plan & architecture:** [docs/PLAN.md](docs/PLAN.md)
- **Decisions & open questions:** [NOTES.md](NOTES.md)
- **Source templates:** `../templates` (the rubric, the sample plans, the equity profile, the pitch template)

## Status

| Stage | What | State |
|---|---|---|
| 1 | Templates read; architecture, data model, screens | ✅ approved |
| 2 | Scaffold, auth, data model, rubric seed | ✅ done |
| 3 | Lending interview + drafting | ✅ done |
| 4 | Uploads, extraction, review screen; encrypted storage; Postgres RLS | ✅ done |
| 5 | Financial model, Financials page, live-formula XLSX export | ✅ done |
| 6 | DOCX/PDF plan export and one-page loan summary | ✅ done |
| 7 | Research with citations (web, SBA, Census, places) | ✅ done |
| 8 | Investor track: 5-year model, deal terms, early-stage profile, PowerPoint pitch deck | ✅ done |
| 9 | Counselor review (comments, rubric scoring, status), admin assignments and retention | ✅ done |
| 10 | Unit tests and the Finestkind end-to-end run; deletion, retention purge, sign-in rate limits; Word/Excel/CSV/tax-return/QuickBooks uploads | ✅ done |
| — | Quick start (type, talk or drop files; optional web lookup the owner checks) and voice input in the advisor chat | ✅ done |

## Starting a plan

**New plan** opens a quick start instead of a form:

1. The owner gives the business name and **types or talks** (the mic uses the browser's own speech recognition, for as long as they like) about the business, and/or **drops in files** (an old plan, a one-pager, statements, a lease).
2. If they leave **"Look the business up online"** ticked, the app searches the web for the business **name and town only**.
3. A review screen shows the basics already filled in, each marked with where it came from, plus a list of details (address, phone, hours, products and so on). Each detail shows its source ("You told us", the file, or the web page with a link). The owner marks each one **Correct**, **Check later** or **Not right**, and can edit any of them. "This isn't my business" sets aside everything from the web.
4. When the plan is created, "Correct" details are confirmed facts; web ones keep their page as a cited source. "Check later" details become suggestions in "Needs your input". "Not right" is dropped. Any files go to the plan's Documents for the usual read-and-confirm review. What the owner typed or said goes to the advisor when the workspace first opens, so it doesn't ask again.

"Skip this and fill in a form" (and any setup without `ANTHROPIC_API_KEY`) gives the original form. The advisor chat also has a mic button, so owners can answer questions out loud.

## Demo video

`demo/plan-builder-demo.mp4` (1920×1080, about 2:40, no audio) is a captioned walkthrough: the landing page, sign-in, plans list, workspace, documents, financials, research and exports as an owner, then the counselor review and the admin page. `demo/poster.png` is a still from it. It was recorded from the local demo data with headless Chrome (puppeteer) and ffmpeg. No advisor messages were sent during recording.

## Requirements

- Node.js 22+ (developed on 22.18) and npm 11+
- Nothing else for local development: Postgres runs from `node_modules` (see below). No Docker needed.

## Setup

```bash
npm install                 # also generates the Prisma client
cp .env.example .env        # then fill in AUTH_SECRET and FILE_ENCRYPTION_KEY:
openssl rand -base64 32     # run twice, paste one result into each
```

npm 11 blocks install scripts by default. If `npm install` warns about them, approve the four this project needs:

```bash
npm install-scripts approve @embedded-postgres/darwin-arm64 @prisma/engines prisma esbuild && npm rebuild
```

(On Linux or Intel Macs the Postgres package name differs, e.g. `@embedded-postgres/linux-x64`.)

## Run locally

Terminal 1, the database (leave it running):

```bash
npm run db
```

Terminal 2, the first time only:

```bash
npm run db:migrate && npm run db:seed
```

Then start the app (terminal 2) and the background worker that reads uploaded documents (terminal 3):

```bash
npm run dev
```

```bash
npm run worker
```

The worker also builds exports and runs the daily retention purge. Without it, uploads stay at "Reading…" and exports stay queued. To try uploads without real documents, `npm run samples` writes five fictional Harbor Light PDFs (a lease, two quotes, a résumé and a P&L) to `samples/`.

Keep dev-server logs out of the project folder: Turbopack watches it, and a log file there makes it reload in a loop.

Open http://localhost:3000 and sign in with one of the seeded demo accounts. No email is sent locally: the sign-in link appears at **http://localhost:3000/dev/mailbox**.

| Email | Role | Sees |
|---|---|---|
| `owner@demo-sbdc.test` | Owner | Their own plans (demo: *Harbor Light Coffee Roasters*, lending track; after the scripts below, *Fieldnote Labs* and *Finestkind Seafoods*) |
| `counselor@demo-sbdc.test` | Counselor | Only clients assigned to them; the Review page scores and comments |
| `admin@demo-sbdc.test` | Admin | Users, roles, counselor assignments, retention, audit log, all clients in the center |

Optional demo data (each is fictional or from the SBDC samples, and safe to re-run):

```bash
NODE_OPTIONS=--conditions=react-server npx tsx scripts/seed-investor-demo.mts
```

```bash
npm run e2e
```

The first builds *Fieldnote Labs* (investor track: profile and pitch deck). The second builds *Finestkind Seafoods* from the retail sample plan and checks its exports. A new owner plan is unassigned until an admin assigns a counselor on the Admin page.

Any other email you sign in with becomes a new **owner** in the demo center, with no plans.

## Scripts

| Script | Does |
|---|---|
| `npm run db` | Start the local Postgres (port 5433, data in `.data/pg`) |
| `npm run db:migrate` | Apply/create Prisma migrations |
| `npm run db:seed` | Seed rubrics (both tracks), the demo center, users and business (idempotent) |
| `npm run db:reset` | Drop and recreate the dev database, then re-seed |
| `npm run dev` | Next.js dev server on :3000 |
| `npm run worker` | Background worker: reads uploaded documents (classification + extraction) |
| `npm run rls:check` | Proves tenant isolation in the database: the app role can't bypass RLS, every tenant table has RLS forced, and one center can't read or write another's rows |
| `npm run samples` | Write fictional sample documents to `samples/` |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | Finestkind end-to-end: builds the sample plan in the dev DB, runs every lending export through the worker's code and checks sources and uses balance at $260,000 everywhere (25 checks; no API key needed) |
| `npm run smoke:deletion` | Retention purge on a throwaway business: rows and encrypted files are removed (needs a retention period set) |
| `npm run smoke:upload` | Runs a fictional QuickBooks P&L (.xlsx) through the worker and the API (needs the worker and `ANTHROPIC_API_KEY`) |
| `npm run typecheck` | Generate route types, then run `tsc` |
| `npm run lint` | ESLint |
| `NODE_OPTIONS=--conditions=react-server npx tsx scripts/smoke-tools.mts` | Exercise the advisor tools against the DB without the model (`--keep` keeps the test plan) |
| `NODE_OPTIONS=--conditions=react-server npx tsx scripts/simulate-interview.mts --turns 24 --keep` | Run a simulated owner (Harbor Light fact sheet) through the real advisor; checks that confirmed figures came from the owner, then prints the drafts. Uses the API |

## Project layout

```
prisma/
  schema.prisma        the full data model (tenancy, rubric, plan state, facts, documents, financials, audit)
  seed.ts              rubric + demo data
src/
  rubric/              rubric definitions transcribed from /templates (lending.ts, investor.ts) + seeding helpers
  auth.ts              Auth.js: magic link (dev mailbox / SMTP) + optional Google; database sessions
  lib/
    db.ts              Prisma clients: `prisma` (app role, RLS) and `adminPrisma`; withTenant()
    dal.ts             data-access layer: every tenant query goes through here
    scope.ts           tenant scoping rules (pure, unit-tested)
    progress.ts        rubric completion math (pure, unit-tested)
    advisor/           the interview: tool loop, tools, prompts, plan-state note
    documents.ts       upload, list, review, apply, delete (audited)
    extraction/        file sniffing, Word/Excel/CSV to text, per-type schemas, checks, fact mapping, model calls
    research/          cited research: web search (with a personal-identifier guard), SBA, Census, places
    export/            document model, DOCX/PDF renderers, lending plan and summary, investor profile, deck/ (layouts, PPTX, SVG/PNG previews)
    review.ts          counselor comments, rubric scores, plan status; admin assignments and retention
    deletion.ts        owner deletion and the retention purge (rows, then encrypted files)
    rate-limit.ts      magic-link limits (per email and per IP)
    storage/           envelope-encrypted blob store (local now, S3 later)
    signed-url.ts      5-minute signed document links
    jobs.ts            Postgres job queue (SKIP LOCKED)
    finance/           pure financial engine (3 or 5 years), spec (fact bindings), investor deal maths, XLSX writer, formula evaluator
    financials.ts      load / save / approve the model, workbook download (audited)
  worker/              background worker
  prompts/             lending interview and extraction prompts (markdown)
  app/
    signin/, dev/mailbox/
    (app)/plans        owner: plan list, rubric progress, delete my data
    (app)/counselor    counselor: client list (completion, placeholders, review status, scores, open comments)
    (app)/admin        admin: retention, counselor assignments, users/roles, audit log
    (workspace)/plans/[planId]   the workspace, plus documents/, financials/, research/, exports/, review/
scripts/db.mjs         dev Postgres launcher (also sets up the sbdc_app role)
scripts/rls-check.mts  database tenant-isolation checks
scripts/e2e-finestkind.mts   Finestkind end-to-end run
scripts/seed-investor-demo.mts   fictional investor-track demo (Fieldnote Labs)
samples/               fictional documents for trying uploads
docs/PLAN.md           approved plan
```

## Environment variables

See [.env.example](.env.example). Secrets stay server-side. The AI interview needs Anthropic credentials, used only by server code: set `ANTHROPIC_API_KEY` in `.env` (create a key at console.anthropic.com), then restart `npm run dev`. Without them the workspace still opens, with the interview disabled. In production, set `EMAIL_SERVER` (an SMTP URL); without it, sign-in fails closed.

The database uses two roles. `DATABASE_URL` is the app role `sbdc_app`, which is subject to row-level security. `DATABASE_ADMIN_URL` is the owner role, used for migrations, the seed and the worker's queue claim. `npm run db` creates the app role locally. `FILE_ENCRYPTION_KEY` encrypts uploaded files at rest; losing it makes them unreadable. `STORAGE_DRIVER=local` stores them in `.data/files` (S3 comes with hosting).
