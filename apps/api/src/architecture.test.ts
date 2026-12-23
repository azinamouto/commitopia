import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Architecture rules enforced by tests, not by convention (docs/backend/01-architecture.md).
const here = dirname(fileURLToPath(import.meta.url));
const apiSrc = here;
const repoSrc = join(here, '..', '..', '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : walk(p);
    return p.endsWith('.ts') ? [p] : [];
  });
}
const rel = (p: string) => relative(apiSrc, p).split(sep).join('/');
const isTest = (f: string) => /\.test\.ts$/.test(f) || f.startsWith('testing/');
const sources = walk(apiSrc).map((p) => ({ file: rel(p), text: readFileSync(p, 'utf8') }));

test('AC-401.7: nothing in src/game-rules or src/contracts imports Nest, Prisma, React, Phaser or the API', () => {
  const offenders: string[] = [];
  for (const dir of ['game-rules', 'contracts']) {
    for (const f of walk(join(repoSrc, dir))) {
      const text = readFileSync(f, 'utf8');
      if (/from\s+['"](@nestjs\/|@prisma\/|prisma|react|react-dom|phaser|express)['"/]/.test(text) || /from\s+['"][^'"]*apps\/api/.test(text)) offenders.push(f);
    }
  }
  assert.deepEqual(offenders, []);
});

test('the API imports the shared rules and contracts only through src/shared (one reference point, never a copy)', () => {
  const offenders = sources.filter((s) => s.file !== 'shared/game-rules.ts' && s.file !== 'shared/domain-types.ts' && /from\s+['"][^'"]*\.\.\/src\/(game-rules|contracts)/.test(s.text));
  assert.deepEqual(offenders.map((o) => o.file), []);
  const copies = walk(apiSrc).filter((f) => /economy\.ts$|definitions\.ts$|placement\.ts$/.test(f));
  assert.deepEqual(copies, [], 'rules must not be copied into the API');
});

test('AC-405.4: only src/ledger touches the balance and ledger tables', () => {
  const table = /\b(resourceBalance|ledgerEntry\.|ledgerLine)\b|\bdb\.ledgerEntry\b|"ResourceBalance"|"LedgerEntry"|"LedgerLine"/;
  const offenders = sources.filter((s) => !s.file.startsWith('ledger/') && !isTest(s.file) && table.test(s.text));
  assert.deepEqual(offenders.map((o) => o.file), []);
});

test('AC-405.4: LedgerService.grant is called only by the trusted internal subsystems, never by a controller', () => {
  const callers = sources.filter((s) => /\.grant\(/.test(s.text) && !isTest(s.file) && !s.file.startsWith('contracts/')).map((s) => s.file).sort();
  // city.service: city creation (starter grant) and level rewards. S5 adds modules/github/** or modules/contributions/**.
  const allowed = (f: string) => f === 'city/city.service.ts' || f === 'ledger/ledger.service.ts' || /^modules\/(github|contributions)\//.test(f);
  assert.deepEqual(callers.filter((f) => !allowed(f)), []);
  for (const s of sources) {
    if (/\.controller\.ts$/.test(s.file) && s.file !== 'ledger/ledger.controller.ts') {
      assert.ok(!/LedgerService|TreasuryService|LEDGER_GRANT_PORT|TREASURY_PORT/.test(s.text), ` must not reach the grant or treasury path`);
    }
  }
});

test('process.env is read only by the config module and the process entry points', () => {
  const allowed = new Set(['config/config.ts', 'main.ts', 'database/seed-cli.ts', 'testing/db.ts']);
  const offenders = sources.filter((s) => !allowed.has(s.file) && !isTest(s.file) && /process\.env/.test(s.text));
  assert.deepEqual(offenders.map((o) => o.file), []);
});

test('the test identity module is imported only by the factory (dynamic, behind the build-time flag)', () => {
  const importers = sources.filter((s) => /test-identity\.module/.test(s.text) && s.file !== 'test-identity/test-identity.module.ts' && !isTest(s.file)).map((s) => s.file);
  assert.deepEqual(importers, ['app.factory.ts']);
  const factory = sources.find((s) => s.file === 'app.factory.ts')!.text;
  assert.ok(/await import\('\.\/test-identity\/test-identity\.module'\)/.test(factory));
  assert.ok(/__TEST_IDENTITY_AVAILABLE__/.test(factory));
  assert.ok(/nodeEnv !== 'production'/.test(factory));
});

test('the contracts folder is dependency-free: no Nest, Prisma, Express or GitHub imports (port hooks for stream S5)', () => {
  const offenders = sources.filter((s) => s.file.startsWith('contracts/') && /from\s+['"](@nestjs|@prisma|express|pg)/.test(s.text));
  assert.deepEqual(offenders.map((o) => o.file), []);
});

test('no source file logs request bodies, cookies or headers directly', () => {
  const offenders = sources.filter((s) => !isTest(s.file) && /(console\.(log|error|warn)|logger\.\w+)\([^)]*(req\.headers|req\.body|\.cookie)/.test(s.text));
  assert.deepEqual(offenders.map((o) => o.file), []);
});
