-- Row-level security: a database-level backstop for tenant isolation.
--
-- The app connects as the restricted role "sbdc_app" (no superuser, no BYPASSRLS). Each query
-- from a request runs in a transaction that first sets app.org_id (src/lib/db.ts withTenant),
-- and these policies only expose rows belonging to that organization. With app.org_id unset,
-- tenant tables return nothing (fail closed). Per-role rules (owner -> own businesses,
-- counselor -> assigned clients) stay in the app's data-access layer.
--
-- Migrations, seeds and the worker's queue claim use the admin role, which bypasses RLS.
-- NEW TENANT TABLES MUST GET A POLICY HERE OR IN A LATER MIGRATION (scripts/rls-check.mts checks).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sbdc_app') THEN
    -- Production: create it with LOGIN and a strong password before migrating, or ALTER it after.
    CREATE ROLE sbdc_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO sbdc_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sbdc_app;
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    REVOKE ALL ON "_prisma_migrations" FROM sbdc_app;
  END IF;
END
$$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sbdc_app;

CREATE OR REPLACE FUNCTION app_org() RETURNS text
  LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('app.org_id', true), '') $$;

CREATE OR REPLACE FUNCTION app_business_ok(bid text) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM "Business" b WHERE b.id = bid AND b."orgId" = app_org())
  $$;

CREATE OR REPLACE FUNCTION app_plan_ok(pid text) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
      SELECT 1 FROM "Plan" p JOIN "Business" b ON b.id = p."businessId"
      WHERE p.id = pid AND b."orgId" = app_org()
    )
  $$;

CREATE OR REPLACE FUNCTION app_document_ok(did text) RETURNS boolean
  LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
      SELECT 1 FROM "Document" d JOIN "Business" b ON b.id = d."businessId"
      WHERE d.id = did AND b."orgId" = app_org()
    )
  $$;


ALTER TABLE "Business" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Business" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Business" FOR ALL USING ("orgId" = app_org()) WITH CHECK ("orgId" = app_org());

ALTER TABLE "Job" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Job" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Job" FOR ALL USING ("orgId" = app_org()) WITH CHECK ("orgId" = app_org());

ALTER TABLE "BusinessMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BusinessMember" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "BusinessMember" FOR ALL USING (app_business_ok("businessId")) WITH CHECK (app_business_ok("businessId"));

ALTER TABLE "CounselorAssignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CounselorAssignment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "CounselorAssignment" FOR ALL USING (app_business_ok("businessId")) WITH CHECK (app_business_ok("businessId"));

ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Plan" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Plan" FOR ALL USING (app_business_ok("businessId")) WITH CHECK (app_business_ok("businessId"));

ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Document" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Document" FOR ALL USING (app_business_ok("businessId")) WITH CHECK (app_business_ok("businessId"));

ALTER TABLE "PlanSection" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlanSection" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PlanSection" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "PlanItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlanItem" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "PlanItem" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "Fact" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Fact" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Fact" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "Person" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Person" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Person" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "Competitor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Competitor" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Competitor" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "Citation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Citation" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Citation" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "ChatMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ChatMessage" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ChatMessage" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "Comment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Comment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Comment" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "RubricScore" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RubricScore" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "RubricScore" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "ExportJob" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ExportJob" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "ExportJob" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "FinancialModel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "FinancialModel" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "FinancialModel" FOR ALL USING (app_plan_ok("planId")) WITH CHECK (app_plan_ok("planId"));

ALTER TABLE "DocumentPage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DocumentPage" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "DocumentPage" FOR ALL USING (app_document_ok("documentId")) WITH CHECK (app_document_ok("documentId"));

ALTER TABLE "Extraction" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Extraction" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Extraction" FOR ALL USING (app_document_ok("documentId")) WITH CHECK (app_document_ok("documentId"));
