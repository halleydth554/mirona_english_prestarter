import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../functions/mirona-auth/index.ts', import.meta.url))],
  bundle: true, write: false, platform: 'neutral', format: 'iife',
  plugins: [{
    name: 'preflight-without-backend',
    setup(plugin) {
      plugin.onResolve({ filter: /^npm:@supabase\/supabase-js@/ }, () => ({ path: 'supabase-js', namespace: 'preflight' }));
      plugin.onLoad({ filter: /./, namespace: 'preflight' }, () => ({
        contents: 'export function createClient() { throw new Error("Unexpected API access"); }',
      }));
    },
  }],
});

const origin = 'https://halleydth554.github.io';
const stage = 'kwhtwflomsrucznsfllg';
const other = 'zyxwvutsrqponmlkjihg';

function preflight(values = {}) {
  const settings = {
    MIRONA_ENVIRONMENT: 'staging',
    SUPABASE_URL: 'https://' + stage + '.supabase.co',
    SUPABASE_ANON_KEY: 'test-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-key',
    MIRONA_WEB_ORIGIN: origin,
    MIRONA_AUTH_CALLBACK: origin + '/mirona_english_prestarter/auth.html',
    MIRONA_HOSTED_PROJECT_REF: stage,
    ...values,
  };
  let handler;
  runInNewContext(bundle.outputFiles[0].text, {
    URL, Headers, Request, Response,
    Deno: { env: { get: key => settings[key] }, serve: endpoint => { handler = endpoint; } },
  });
  return requestOrigin => handler(new Request('https://example.invalid/functions/v1/mirona-auth', {
    method: 'OPTIONS', headers: {
      Origin: requestOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'apikey,content-type',
    },
  }));
}

test('uses the Pages origin for CORS with a repository-scoped auth callback', async () => {
  const call = preflight();
  const response = await call(origin);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.match(response.headers.get('Access-Control-Allow-Headers'), /apikey/);
  assert.equal(response.headers.get('Vary'), 'Origin');

  const denied = await call('https://another-owner.github.io');
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('Access-Control-Allow-Origin'), null);
});

test('rejects unrelated projects, an origin with a path, and callbacks on another origin', async () => {
  for (const change of [
    { MIRONA_HOSTED_PROJECT_REF: other },
    { SUPABASE_URL: 'https://' + other + '.supabase.co' },
    { MIRONA_AUTH_CALLBACK: origin + '/another-repo/auth.html' },
    { MIRONA_WEB_ORIGIN: origin + '/mirona_english_prestarter/' },
    { MIRONA_AUTH_CALLBACK: 'https://another-owner.github.io/mirona_english_prestarter/auth.html' },
  ]) {
    const response = await preflight(change)(origin);
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
});
