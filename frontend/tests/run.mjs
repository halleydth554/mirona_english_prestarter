import { build } from 'esbuild';
import { mkdir, mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const cache = resolve('node_modules/.cache');
await mkdir(cache, { recursive: true });
const output = await mkdtemp(join(cache, 'mirona-v2-unit-'));
const names = ['catalog', 'storage', 'audio', 'administration', 'auth-environment', 'questions', 'exercise-interaction', 'practice', 'assignments', 'alphabet-island', 'number-express', 'studio', 'color-worlds'];
try {
  await build({
    entryPoints: names.map(name => 'frontend/tests/' + name + '.test.ts'),
    outdir: output,
    outExtension: { '.js': '.mjs' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    define: { 'import.meta.env.PROD': 'false' },
    loader: { '.svg': 'dataurl', '.webp': 'dataurl' },
  });
  const result = spawnSync(process.execPath, ['--test', ...names.map(name => join(output, name + '.test.mjs'))], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  for (const name of await readdir(output)) await unlink(join(output, name));
  await rmdir(output);
}
