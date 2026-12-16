// Dev only: makes sure the restricted app role (used by DATABASE_URL) can log in.
// The RLS migration creates the role; production creates it with its own secret password.
// Run standalone with `node scripts/db-roles.mjs`, or it runs from `npm run db` on start.
import pg from "pg";

export async function ensureAppRole({ port = 5433 } = {}) {
  const client = new pg.Client({ host: "localhost", port, user: "sbdc", password: "sbdc_dev", database: "sbdc" });
  await client.connect();
  try {
    await client.query(`DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdc_app') THEN
          CREATE ROLE sbdc_app LOGIN PASSWORD 'sbdc_app_dev' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        ELSE
          ALTER ROLE sbdc_app LOGIN PASSWORD 'sbdc_app_dev';
        END IF;
      END $$;`);
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await ensureAppRole({ port: Number(process.env.DEV_PG_PORT ?? 5433) });
  console.log("[db] app role sbdc_app can log in");
}
