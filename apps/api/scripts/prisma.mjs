// Runs the Prisma CLI against the repo-level schema (../../prisma/schema.prisma) without letting it
// auto-install packages into the repository root (which would edit the root package.json and lockfile).
//   node scripts/prisma.mjs generate | migrate deploy | validate | migrate diff ...
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const schema = join(here, '..', '..', '..', 'prisma', 'schema.prisma');
const args = process.argv.slice(2);
// generate resolves @prisma/client relative to the schema file. The package lives in apps/api/node_modules,
// so generate from a gitignored copy of the schema placed inside apps/api.
if (args[0] === 'generate' && !args.includes('--schema')) {
  const copyDir = join(here, '..', '.prisma-schema');
  mkdirSync(copyDir, { recursive: true });
  copyFileSync(schema, join(copyDir, 'schema.prisma'));
  args.push('--schema', join(copyDir, 'schema.prisma'));
}
const needsSchema = !args.includes('--schema') && !(args[0] === 'migrate' && args[1] === 'diff');
const cli = join(here, '..', 'node_modules', 'prisma', 'build', 'index.js');
const res = spawnSync(process.execPath, [cli, ...args, ...(needsSchema ? ['--schema', schema] : [])], {
  stdio: 'inherit',
  env: { ...process.env, PRISMA_GENERATE_SKIP_AUTOINSTALL: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
});
process.exit(res.status ?? 1);
