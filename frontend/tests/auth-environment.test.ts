import { it } from 'node:test';
import assert from 'node:assert/strict';
import { authEnvironment } from '../services/auth-environment';

const publicKey = 'sb_publishable_synthetic_test';
const local = { environment: 'local', url: 'http://127.0.0.1:45431', publishableKey: publicKey };
const hosted = { environment: 'staging', url: 'https://kwhtwflomsrucznsfllg.supabase.co',
  webOrigin: 'https://halleydth554.github.io', publishableKey: publicKey };

it('accepts only an isolated loopback API for local sign-in', () => {
  assert.deepEqual(authEnvironment(local), local);
  for (const url of [hosted.url, 'http://localhost', 'http://127.0.0.1.local.test:45431',
    'http://user@127.0.0.1:45431', 'http://localhost:45431/private', 'http://localhost:45431/?token=value']) {
    assert.equal(authEnvironment({ ...local, url }), undefined);
  }
});

it('pins Pre-starter and rejects unrelated hosted projects or credential-bearing config', () => {
  assert.ok(authEnvironment(hosted));
  assert.equal(authEnvironment({ ...hosted, url: 'https://abcdefghijklmnopqrst.supabase.co' }), undefined);
  assert.equal(authEnvironment({ ...hosted, webOrigin: undefined }), undefined);
  assert.equal(authEnvironment({ ...hosted, environment: 'production' }), undefined);
  assert.equal(authEnvironment({ ...hosted, url: hosted.url + '.example.test' }), undefined);
  assert.equal(authEnvironment({ ...hosted, publishableKey: 'sb_secret_synthetic' }), undefined);
  assert.equal(authEnvironment({ ...hosted, webOrigin: 'https://another-owner.github.io' }), undefined);
  const key = (role: string) => 'e30.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.signature';
  assert.equal(authEnvironment({ ...local, publishableKey: key('service_role') }), undefined);
  assert.ok(authEnvironment({ ...local, publishableKey: key('anon') }));
});
