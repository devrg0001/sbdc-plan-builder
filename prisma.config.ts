import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Migrations and seeds run as the admin role (it owns the tables and bypasses RLS);
  // the app itself connects with the restricted DATABASE_URL.
  datasource: {
    url: process.env.DATABASE_ADMIN_URL ?? env("DATABASE_URL"),
  },
});
