// Dev-only Postgres: runs real Postgres binaries from node_modules (no Docker / system install).
// Data persists in .data/pg. Production uses any Postgres via DATABASE_URL.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { ensureAppRole } from "./db-roles.mjs";

const databaseDir = new URL("../.data/pg", import.meta.url).pathname;
const port = Number(process.env.DEV_PG_PORT ?? 5433);
const pg = new EmbeddedPostgres({ databaseDir, user: "sbdc", password: "sbdc_dev", port, persistent: true });

const fresh = !existsSync(`${databaseDir}/PG_VERSION`);
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("sbdc");
await ensureAppRole({ port });
console.log(`[db] Postgres ready on localhost:${port} (db: sbdc). Ctrl+C to stop.`);

const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
