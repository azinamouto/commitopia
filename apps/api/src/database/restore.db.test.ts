import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDatabase, SKIP_NO_POSTGRES, withClient, ADMIN_URL } from '../testing/db';
import { startHarness, login, trustedGrant, getCity } from '../testing/app';

// AC-407.3: backup and restore drill. Takes a custom-format dump of a populated database, restores it into a
// scratch database and runs the drift view plus row-count checks on the restored copy.
// Needs pg_dump / pg_restore (PATH or PG_BIN); skipped, loudly, when they are not found.
const bin = process.env.PG_BIN ?? '';
const tool = (n: string) => (bin ? join(bin, n) : n);
const hasTools = spawnSync(tool('pg_dump'), ['--version']).status === 0 && spawnSync(tool('pg_restore'), ['--version']).status === 0;
const skip = SKIP_NO_POSTGRES || (hasTools ? false : 'BLOCKED(no pg_dump/pg_restore on PATH; set PG_BIN)');

test('AC-407.3: dump, restore into a scratch database, and the restored copy passes the drift view', { skip }, async () => {
  const h = await startHarness();
  const dir = mkdtempSync(join(tmpdir(), 'commitopia-restore-'));
  const restored = `cm_restore_${Date.now().toString(36)}`;
  try {
    const p = await login(h, 'restore');
    const c = await getCity(h, p);
    await trustedGrant(h, c.id, { coins: 12 });
    await h.http().post('/api/v1/city/expand').set(p.headers()).send({ expectedRevision: c.revision + 1 });
    const dump = join(dir, 'backup.dump');
    const url = new URL(h.db.adminDbUrl);
    const common = ['-h', url.hostname, '-p', url.port, '-U', url.username || 'postgres'];
    const d = spawnSync(tool('pg_dump'), [...common, '-Fc', '-f', dump, h.db.name], { encoding: 'utf8' });
    assert.equal(d.status, 0, d.stderr);

    await withClient(ADMIN_URL!, async (cl) => {
      await cl.query(`CREATE DATABASE ${restored}`);
    });
    const r = spawnSync(tool('pg_restore'), [...common, '--no-owner', '-d', restored, dump], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);

    const restoredUrl = new URL(h.db.adminDbUrl);
    restoredUrl.pathname = `/${restored}`;
    await withClient(restoredUrl.toString(), async (cl) => {
      assert.equal((await cl.query('SELECT * FROM commitopia_ledger_drift')).rows.length, 0);
      assert.equal((await cl.query('SELECT * FROM commitopia_transfer_imbalance')).rows.length, 0);
      const live = await withClient(h.db.adminDbUrl, async (src) => (await src.query(`SELECT (SELECT count(*) FROM "LedgerEntry")::int AS e, (SELECT count(*) FROM "PlacedBuilding")::int AS b, (SELECT sum(amount) FROM "ResourceBalance")::int AS s`)).rows[0]);
      const copy = (await cl.query(`SELECT (SELECT count(*) FROM "LedgerEntry")::int AS e, (SELECT count(*) FROM "PlacedBuilding")::int AS b, (SELECT sum(amount) FROM "ResourceBalance")::int AS s`)).rows[0];
      assert.deepEqual(copy, live);
      assert.ok(live.e >= 2);
      // The restored ledger is still append-only (triggers came across).
      await assert.rejects(cl.query(`UPDATE "LedgerLine" SET delta = delta + 1`), /immutable/);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    await withClient(ADMIN_URL!, async (cl) => {
      await cl.query(`DROP DATABASE IF EXISTS ${restored} WITH (FORCE)`);
    });
    await h.close();
  }
});
