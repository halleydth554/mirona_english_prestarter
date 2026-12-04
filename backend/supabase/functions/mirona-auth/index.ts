import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

import { hostedCallback, hostedOrigin, hostedProjectRef } from '../_shared/hosted.ts';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const aliasDomain = 'students.mirona.invalid';
const settings = (() => {
  const mode = Deno.env.get('MIRONA_ENVIRONMENT');
  const rawUrl = Deno.env.get('SUPABASE_URL');
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const web = Deno.env.get('MIRONA_WEB_ORIGIN');
  const callback = Deno.env.get('MIRONA_AUTH_CALLBACK');
  if (!rawUrl || !publicKey || !serviceKey || !web || !callback || (mode !== 'local' && mode !== 'staging')) return null;
  try {
    const url = new URL(rawUrl), origin = new URL(web), redirect = new URL(callback);
    if (origin.origin !== web || redirect.origin !== web || !redirect.pathname.endsWith('/auth.html') ||
      redirect.search || redirect.hash || redirect.username || redirect.password || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) return null;
    if (mode === 'local') {
      if (url.protocol !== 'http:' || !['kong', '127.0.0.1', 'localhost'].includes(url.hostname) ||
        !['localhost','127.0.0.1'].includes(origin.hostname)) return null;
    } else {
      if (Deno.env.get('MIRONA_HOSTED_PROJECT_REF') !== hostedProjectRef || web !== hostedOrigin ||
        redirect.href !== hostedCallback || url.origin !== 'https://' + hostedProjectRef + '.supabase.co') return null;
    }
    const inviteDomains = (Deno.env.get('MIRONA_INVITE_DOMAINS') ?? '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    return { mode, url: url.origin, publicKey, serviceKey, web, callback: redirect.href, inviteDomains };
  } catch { return null; }
})();

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;
function reply(status: number, payload: unknown, origin?: string) {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Vary: 'Origin' });
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

async function readInput(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) return {};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) { await reader.cancel(); return {}; }
      body += decoder.decode(value, { stream: true });
    }
    const input: unknown = JSON.parse(body + decoder.decode());
    return input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  } catch { return {}; }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get('origin');
  const configuration = settings;
  if (!configuration || origin !== configuration.web) return reply(403, { error: 'Unavailable' });
  const respond = (status: number, body: unknown) => reply(status, body, configuration.web);
  if (request.method === 'OPTIONS') return respond(200, {});
  if (request.method !== 'POST' || !request.headers.get('content-type')?.startsWith('application/json')) return respond(400, { error: 'Invalid request' });
  try {
    const service = createClient(configuration.url, configuration.serviceKey, noSession);
    const marker = await service.schema('mirona_api').rpc('environment');
    if (marker.error || marker.data !== configuration.mode) return respond(503, { error: 'Unavailable' });
    const input = await readInput(request);
    const privileged = service.schema('mirona_api');
    if (input.action === 'identify-student') {
      if (typeof input.name !== 'string' || input.name.length > 160 ||
        typeof input.classId !== 'string' || !uuid.test(input.classId)) return respond(400, { error: 'Sign-in unavailable' });
      const identified = await privileged.rpc('identify_student', { p_class: input.classId, p_name: input.name });
      return identified.data === true ? respond(200, { ok: true }) : respond(429, { error: 'Sign-in unavailable' });
    }
    if (input.action === 'activate-device') {
      const failure = () => respond(401, { error: 'Sign-in unavailable' });
      if (typeof input.token !== 'string' || !/^[a-f0-9]{64}$/.test(input.token)) return failure();
      const consumed = await privileged.rpc('consume_student_device', { p_token: input.token });
      if (consumed.error || typeof consumed.data?.id !== 'string' || !uuid.test(consumed.data.id)) return failure();
      const { email, id: device } = consumed.data;
      if (typeof email !== 'string' || !email.endsWith('@' + aliasDomain)) return failure();
      const link = await service.auth.admin.generateLink({ type: 'magiclink', email });
      if (link.error || !link.data.properties?.hashed_token) return respond(401, { error: 'Sign-in unavailable' });
      const auth = createClient(configuration.url, configuration.publicKey, noSession).auth;
      const result = await auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
      const session = result.data.session;
      if (result.error || !session) return respond(401, { error: 'Sign-in unavailable' });
      const claims = await auth.getClaims(session.access_token);
      const sessionId = claims.data?.claims.session_id;
      if (claims.error || typeof sessionId !== 'string' || !uuid.test(sessionId)) return respond(401, { error: 'Sign-in unavailable' });
      const activated = await privileged.rpc('activate_student_device', { p_device: device, p_session: sessionId });
      if (activated.error || activated.data !== true) {
        await auth.signOut({ scope: 'local' });
        return failure();
      }
      return respond(200, { access_token: session.access_token, refresh_token: session.refresh_token });
    }
    if (input.action !== 'invite-teacher' && input.action !== 'provision-student') return respond(400, { error: 'Invalid request' });
    const token = request.headers.get('authorization')?.replace(/^Bearer /i, '');
    if (!token?.startsWith('ey') || typeof input.orgId !== 'string' || !uuid.test(input.orgId) ||
      typeof input.profileId !== 'string' || !uuid.test(input.profileId)) return respond(403, { error: 'Access denied' });
    const caller = createClient(configuration.url, configuration.publicKey, {
      ...noSession, global: { headers: { Authorization: 'Bearer ' + token } },
    });
    const identity = await caller.auth.getUser(token);
    if (identity.error || !identity.data.user) return respond(403, { error: 'Access denied' });
    const role = input.action === 'invite-teacher' ? 'teacher' : 'student';
    const args = { p_org: input.orgId, p_profile: input.profileId, p_role: role };
    const target = await caller.schema('mirona_api').rpc('provision_target', args);
    if (target.error || target.data !== true) return respond(403, { error: 'Access denied' });
    let account;
    if (role === 'teacher') {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
        !configuration.inviteDomains.includes(email.split('@')[1]!)) return respond(400, { error: 'Email domain unavailable' });
      account = await service.auth.admin.inviteUserByEmail(email, { redirectTo: configuration.callback });
    } else {
      account = await service.auth.admin.createUser({ email: crypto.randomUUID() + '@' + aliasDomain, email_confirm: true });
    }
    if (account.error || !account.data.user) return respond(409, { error: 'Account unavailable' });
    const binding = await caller.schema('mirona_api').rpc('bind_account', { ...args, p_subject: account.data.user.id });
    // Only clean up accounts created by this request. Provider invitation delivery cannot be rolled back.
    if (binding.error) {
      if (role === 'student') await service.auth.admin.deleteUser(account.data.user.id);
      return respond(409, { error: 'Account unavailable' });
    }
    return respond(200, { ok: true });
  } catch {
    return respond(503, { error: 'Unavailable' });
  }
});
