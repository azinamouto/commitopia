// Test-only helpers (never imported by src/main.ts or the production bundle).
//
// DB-backed tests run only when DATABASE_URL is set. For tests it must point at a PostgreSQL cluster where the
// connecting role may CREATE DATABASE and CREATE ROLE (a local throwaway cluster from scripts/pg-local.mjs or
// a CI service container), e.g. postgresql://postgres@127.0.0.1:54329/postgres. Each test file gets its own
// freshly migrated database, owned by commitopia_migrate and used through commitopia_app (the runtime role).
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..', '..');
export const MIGRATIONS_DIR = join(repoRoot, 'prisma', 'migrations');
const ROLES_SQL = join(repoRoot, 'prisma', 'provision', 'roles.sql');
const ROLE_PASSWORD = 'commitopia_test_pw';

export const ADMIN_URL = process.env.DATABASE_URL;

/** Pass as `{ skip }` to node:test. Never silently green: the reason names the missing prerequisite. */
export const SKIP_NO_POSTGRES: string | false = ADMIN_URL ? false : 'BLOCKED(no PostgreSQL): set DATABASE_URL to a PostgreSQL cluster (see apps/api/scripts/pg-local.mjs)';

export interface TestDatabase {
  name: string;
  /** Runtime role URL (DML only). */
  appUrl: string;
  /** Schema owner URL (DDL). */
  migrateUrl: string;
  /** Administrator URL pointed at this database. */
  adminDbUrl: string;
  drop(): Promise<void>;
}

function withCredentials(base: string, user: string | null, password: string | null, database: string): string {
  const u = new URL(base);
  if (user !== null) u.username = user;
  if (password !== null) u.password = password;
  u.pathname = `/${database}`;
  return u.toString();
}

export async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

export function migrationFiles(): string[] {
  return [join(MIGRATIONS_DIR, '20261224000000_init', 'migration.sql')];
}

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!ADMIN_URL) throw new Error('DATABASE_URL is not set');
  const name = `cm_test_${randomBytes(6).toString('hex')}`;
  await withClient(ADMIN_URL, async (c) => {
    // Test files run in parallel processes; role DDL is cluster-wide and must not interleave.
    await c.query('SELECT pg_advisory_lock(424242)');
    await c.query(readFileSync(ROLES_SQL, 'utf8').split('REVOKE ALL ON SCHEMA')[0]!); // role creation only; grants run after migration
    await c.query(`ALTER ROLE commitopia_migrate PASSWORD '${ROLE_PASSWORD}' CREATEDB`);
    await c.query(`ALTER ROLE commitopia_app PASSWORD '${ROLE_PASSWORD}'`);
    await c.query(`CREATE DATABASE ${name} OWNER commitopia_migrate`);
    await c.query('SELECT pg_advisory_unlock(424242)');
  });
  const adminDbUrl = withCredentials(ADMIN_URL, null, null, name);
  const migrateUrl = withCredentials(ADMIN_URL, 'commitopia_migrate', ROLE_PASSWORD, name);
  const appUrl = withCredentials(ADMIN_URL, 'commitopia_app', ROLE_PASSWORD, name);

  await withClient(migrateUrl, async (c) => {
    for (const f of migrationFiles()) await c.query(readFileSync(f, 'utf8'));
  });
  // Grants (idempotent) now that the tables exist.
  await withClient(adminDbUrl, async (c) => {
    const grants = readFileSync(ROLES_SQL, 'utf8');
    await c.query(grants.slice(grants.indexOf('REVOKE ALL ON SCHEMA')));
  });

  return {
    name,
    appUrl,
    migrateUrl,
    adminDbUrl,
    async drop() {
      await withClient(ADMIN_URL, async (c) => {
        await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      });
    },
  };
}
