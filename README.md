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
| 3 | Lending interview + drafting | next |
| 4–10 | Uploads, financials, exports, research, investor track, counselor tools, tests | planned |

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

Then start the app:

```bash
npm run dev
```

Open http://localhost:3000 and sign in with one of the seeded demo accounts. No email is sent locally: the sign-in link appears at **http://localhost:3000/dev/mailbox**.

| Email | Role | Sees |
|---|---|---|
| `owner@demo-sbdc.test` | Owner | Their own plans (demo: *Harbor Light Coffee Roasters*, lending track) |
| `counselor@demo-sbdc.test` | Counselor | Only clients assigned to them |
| `admin@demo-sbdc.test` | Admin | Users, roles, retention, audit log, all clients in the center |

Any other email you sign in with becomes a new **owner** in the demo center, with no plans.

## Scripts

| Script | Does |
|---|---|
| `npm run db` | Start the local Postgres (port 5433, data in `.data/pg`) |
| `npm run db:migrate` | Apply/create Prisma migrations |
| `npm run db:seed` | Seed rubrics (both tracks), the demo center, users and business (idempotent) |
| `npm run db:reset` | Drop and recreate the dev database, then re-seed |
| `npm run dev` | Next.js dev server on :3000 |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | Generate route types, then run `tsc` |
| `npm run lint` | ESLint |

## Project layout

```
prisma/
  schema.prisma        the full data model (tenancy, rubric, plan state, facts, documents, financials, audit)
  seed.ts              rubric + demo data
src/
  rubric/              rubric definitions transcribed from /templates (lending.ts, investor.ts) + seeding helpers
  auth.ts              Auth.js: magic link (dev mailbox / SMTP) + optional Google; database sessions
  lib/
    db.ts              Prisma client (only the DAL and auth import it)
    dal.ts             data-access layer: every tenant query goes through here
    scope.ts           tenant scoping rules (pure, unit-tested)
    progress.ts        rubric completion math (pure, unit-tested)
  app/
    signin/, dev/mailbox/
    (app)/plans        owner: plan list + rubric progress
    (app)/counselor    counselor: client list
    (app)/admin        admin: users/roles, retention, audit log
scripts/db.mjs         dev Postgres launcher
docs/PLAN.md           approved plan
```

## Environment variables

See [.env.example](.env.example). Secrets stay server-side. `ANTHROPIC_API_KEY` is first needed in stage 3, and only by server code. In production, set `EMAIL_SERVER` (an SMTP URL); without it, sign-in fails closed.
