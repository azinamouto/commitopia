-- Role provisioning (DT-407). Run by an administrator, NOT by a migration, so credentials never enter git.
-- Passwords are set separately from the host's secret store:
--   ALTER ROLE commitopia_migrate PASSWORD '...';  ALTER ROLE commitopia_app PASSWORD '...';
--
-- commitopia_migrate owns the schema objects and runs `prisma migrate deploy`.
-- commitopia_app is the API runtime role: DML only. No CREATE/DROP/ALTER, no TRUNCATE, no trigger rights.
-- Ledger immutability is enforced by triggers (commitopia_ledger_guard), not by grants.
--
-- Idempotent. Run once per cluster as a role allowed to CREATE ROLE, then once per database
-- (the GRANT section) after each migration run that adds tables (default privileges cover new tables
-- created by commitopia_migrate).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'commitopia_migrate') THEN
    CREATE ROLE commitopia_migrate LOGIN NOSUPERUSER NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'commitopia_app') THEN
    CREATE ROLE commitopia_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO commitopia_migrate;
GRANT USAGE ON SCHEMA public TO commitopia_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO commitopia_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO commitopia_app;

ALTER DEFAULT PRIVILEGES FOR ROLE commitopia_migrate IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO commitopia_app;
ALTER DEFAULT PRIVILEGES FOR ROLE commitopia_migrate IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO commitopia_app;
