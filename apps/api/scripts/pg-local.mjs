// Starts a throwaway PostgreSQL cluster for local DB-backed tests (needs the PostgreSQL binaries on PATH
// or PG_BIN). Prints the env vars the tests read. Stop with: node scripts/pg-local.mjs stop
//   node scripts/pg-local.mjs start   -> initdb (if needed) + pg_ctl start, port 54329, trust auth, loopback only
//   node scripts/pg-local.mjs stop
// Superuser is `postgres`; the tests create the commitopia_app / commitopia_migrate roles themselves.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const bin = process.env.PG_BIN ?? '';
const exe = (n) => (bin ? join(bin, n) : n);
const dir = process.env.PG_LOCAL_DIR ?? join(tmpdir(), 'commitopia-pg');
const port = process.env.PG_LOCAL_PORT ?? '54329';
const cmd = process.argv[2] ?? 'start';

if (cmd === 'start') {
  if (!existsSync(join(dir, 'PG_VERSION'))) {
    mkdirSync(dir, { recursive: true });
    execFileSync(exe('initdb'), ['-D', dir, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C'], { stdio: 'inherit' });
  }
  execFileSync(exe('pg_ctl'), ['-D', dir, '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c max_connections=200`, '-l', join(dir, 'server.log'), '-w', 'start'], { stdio: 'ignore' });
  console.log(`MIGRATION_ADMIN_URL=postgresql://postgres@127.0.0.1:${port}/postgres`);
} else if (cmd === 'stop') {
  execFileSync(exe('pg_ctl'), ['-D', dir, '-m', 'fast', '-w', 'stop'], { stdio: 'inherit' });
} else {
  console.error('usage: pg-local.mjs start|stop');
  process.exit(2);
}
