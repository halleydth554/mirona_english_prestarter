import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const scope = 'https://www.googleapis.com/auth/drive.file';
const workdir = new URL('../../../.local/supabase/', import.meta.url);

async function requestGrant(client, owner) {
  const verifier = randomBytes(48).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const redirect = `http://127.0.0.1:${server.address().port}/oauth/google-drive`;
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope, state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    access_type: 'offline', prompt: 'consent select_account', login_hint: owner,
  }).toString();
  try {
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Google authorization timed out.')), 5 * 60 * 1000);
      server.on('request', (request, response) => {
        const expected = new URL(redirect);
        const url = new URL(request.url ?? '/', expected.origin);
        const received = Buffer.from(url.searchParams.get('state') ?? '');
        const original = Buffer.from(state);
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        if (request.method !== 'GET' || request.headers.host !== expected.host || url.origin !== expected.origin ||
            url.pathname !== expected.pathname || received.length !== original.length || !timingSafeEqual(received, original)) {
          response.writeHead(404).end(); return;
        }
        clearTimeout(timer);
        const result = url.searchParams.get('code');
        response.end('Return to the Mirona setup terminal.');
        if (!result || url.searchParams.has('error')) reject(new Error('Google authorization was declined.'));
        else resolve(result);
      });
      console.log('Open this Google authorization link on this computer and select the test Drive owner.\n' + auth.href);
    });
    const reply = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
      body: new URLSearchParams({ client_id: client.client_id, client_secret: client.client_secret,
        redirect_uri: redirect, code, code_verifier: verifier, grant_type: 'authorization_code' }),
    });
    if (!reply.ok) throw new Error('Google did not exchange the authorization code.');
    const grant = await reply.json();
    if (grant.scope?.trim() !== scope || !grant.access_token || !grant.refresh_token)
      throw new Error('Google did not provide offline access with only drive.file.');
    const account = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: 'Bearer ' + grant.access_token }, redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (!account.ok || (await account.json()).user?.emailAddress?.toLowerCase() !== owner)
      throw new Error('Drive could not verify the requested test account.');
    return grant.refresh_token;
  } finally { server.close(); }
}

async function main() {
  const [file, email] = process.argv.slice(2);
  const owner = email?.trim().toLowerCase();
  if (!file || !owner || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(owner))
    throw new Error('Run connect-video-drive.mjs with the Desktop OAuth JSON path and test Drive owner email.');
  const client = JSON.parse(await readFile(file, 'utf8')).installed;
  if (!client?.client_id?.endsWith('.apps.googleusercontent.com') || !client.client_secret)
    throw new Error('Choose a Desktop OAuth client JSON from Google Cloud.');
  const refresh = await requestGrant(client, owner);
  const secrets = new URL('functions/.env', workdir);
  const temp = new URL('functions/.env.mirona-' + randomBytes(8).toString('hex'), workdir);
  const values = {
    MIRONA_VIDEO_GOOGLE_CLIENT_ID: client.client_id, MIRONA_VIDEO_GOOGLE_CLIENT_SECRET: client.client_secret,
    MIRONA_VIDEO_GOOGLE_REFRESH_TOKEN: refresh, MIRONA_VIDEO_OWNER_EMAIL: owner,
  };
  const existing = await readFile(secrets, 'utf8').catch(error => { if (error.code !== 'ENOENT') throw error; return ''; });
  const other = existing.split(/\r?\n/).filter(line => !Object.hasOwn(values, line.match(/^\s*(?:export\s+)?([A-Z_]+)\s*=/)?.[1]));
  const output = [...other, ...Object.entries(values).map(([key, value]) => key + '=' + JSON.stringify(value)), ''].join('\n');
  await mkdir(new URL('functions/', workdir), { recursive: true });
  try {
    await writeFile(temp, output, { mode: 0o600, flag: 'wx' });
    await rename(temp, secrets);
  } finally { await rm(temp, { force: true }); }
  console.log('Local secrets saved. Restart Supabase Local and verify Drive from the Administrator workspace.');
}

main().catch(error => {
  console.error(error.code || error instanceof SyntaxError ? 'Could not complete local OAuth setup. Check the client file and workspace.' : error.message);
  process.exitCode = 1;
});
