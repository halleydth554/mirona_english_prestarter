import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { totp } from './totp.mjs';

const origin = 'http://127.0.0.1:4282';
const base = 'http://127.0.0.1:45431';
const org = '60000000-0000-4000-8000-000000000001';
const [action, ...ids] = process.argv.slice(2);
const fixtureFile = name => new URL('../../../.local/' + name, import.meta.url);

async function main() {
  assert.ok(action === 'check' && !ids.length || action === 'trash' && ids.length > 0 &&
    ids.every(id => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)),
    'Use video-test.mjs check or video-test.mjs trash <synthetic submission UUID> …');
  const config = JSON.parse(await readFile(new URL('../../../frontend/auth-config.json', import.meta.url), 'utf8'));
  assert.ok(config.environment === 'local' && config.url === base && config.webOrigin === origin);
  const client = createClient(base, config.publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  assert.equal((await client.schema('mirona_api').rpc('environment')).data, 'local');
  const endpoint = base + '/functions/v1/mirona-video/';
  const edge = (name, token, headers = {}) => fetch(endpoint + name, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000),
    headers: { Origin: origin, apikey: config.publishableKey, 'x-video-org': org, ...headers,
      ...(token && { Authorization: 'Bearer ' + token }) } });
  if (action === 'check') {
    assert.equal((await edge('setup', undefined, { Origin: 'https://example.test' })).status, 403, 'Foreign origin must be denied');
    assert.equal((await edge('setup')).status, 401, 'Anonymous setup must be denied');
  }
  const fixture = JSON.parse(await readFile(fixtureFile('local-fixture.json'), 'utf8'));
  assert.equal(fixture.admin.email, 'mirona-local-admin@example.test');
  const signIn = await client.auth.signInWithPassword(fixture.admin);
  assert.ok(!signIn.error && signIn.data.user?.app_metadata?.mirona_fixture === 'phase-6d2', 'Synthetic Admin required');
  try {
    if (action === 'check') assert.equal((await edge('setup', signIn.data.session.access_token)).status, 403, 'Setup requires MFA');
    const mfa = await client.auth.mfa.challengeAndVerify({ factorId: fixture.adminFactorId, code: totp(fixture.adminTotp) });
    assert.ok(!mfa.error && mfa.data.access_token, 'Synthetic Admin MFA failed');
    if (action === 'check') {
      const response = await edge('setup', mfa.data.access_token);
      assert.equal(response.status, 503, 'Expected missing OAuth configuration, received HTTP ' + response.status);
      assert.match((await response.json()).error, /Google Drive setup is not complete/);
      console.log('PASS: Supabase Local denies foreign origin, anonymous access, and Admin without MFA. Authorized setup reports missing Drive secrets.');
      return;
    }
    for (const id of ids) {
      const response = await edge('delete', mfa.data.access_token, { 'x-video-submission': id });
      assert.ok(response.ok && (await response.json()).status === 'deleted', 'Trash was not confirmed. Check the local results and retry pending deletion.');
    }
    console.log('Drive confirmed removal for ' + ids.length + ' synthetic submission(s).');
  } finally { await client.auth.signOut({ scope: 'local' }); }
}

main().catch(error => {
  console.error(error.code === 'ERR_ASSERTION' ? error.message : 'Local video test could not run. Check the Supabase stack and synthetic fixture.');
  process.exitCode = 1;
});
