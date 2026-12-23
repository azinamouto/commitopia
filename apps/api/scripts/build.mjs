// Production bundle: dist/main.cjs. Bundles the shared rule engine from ../../src (imported by path, never copied)
// and keeps node_modules external. __TEST_IDENTITY_AVAILABLE__=false removes the test-only identity module
// from the bundle entirely (see src/test-identity/test-identity.module.ts).
// Decorators: no emitDecoratorMetadata, so every constructor parameter uses an explicit @Inject token.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = join(root, 'dist', 'main.cjs');

await build({
  entryPoints: [join(root, 'src', 'main.ts')],
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  packages: 'external',
  define: { __TEST_IDENTITY_AVAILABLE__: 'false' },
  tsconfig: join(root, 'tsconfig.json'),
  logLevel: 'warning',
});

const out = readFileSync(bundle, 'utf8');
for (const forbidden of ['TestIdentityController', 'test-identity']) {
  if (out.includes(forbidden)) {
    console.error(`build check failed: production bundle contains "${forbidden}"`);
    process.exit(1);
  }
}
console.log(`built ${bundle} (${out.length} bytes); test identity absent`);
