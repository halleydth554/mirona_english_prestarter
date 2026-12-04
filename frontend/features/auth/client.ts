import { createClient } from '@supabase/supabase-js';
import { authEnvironment } from '../../services/auth-environment';
import type { AuthEnvironment } from '../../services/auth-environment';

export type Role = 'student' | 'teacher' | 'admin';
export interface Identity {
  org_id: string; profile_id: string; display_name: string; role: Role;
  status: 'active' | 'expired' | 'disabled' | 'mfa-required';
}

export function authURL() {
  return new URL('./auth.html', location.href).href;
}

export async function connect(portal: 'management' | 'student', signal?: AbortSignal) {
  const response = await fetch(new URL('./auth-config.json', location.href), { cache: 'no-store', redirect: 'error', signal });
  if (!response.ok) throw new Error('Sign-in is unavailable.');
  const config = await response.json();
  const environment = authEnvironment(config);
  if (!environment) throw new Error('Sign-in is unavailable.');
  if (environment.environment === 'local' && !['127.0.0.1', 'localhost'].includes(location.hostname))
    throw new Error('Sign-in is unavailable.');
  if (config.webOrigin !== undefined && config.webOrigin !== location.origin ||
    environment.environment === 'staging' && config.webOrigin !== location.origin)
    throw new Error('Sign-in is unavailable.');
  const marker = await fetch(environment.url + '/rest/v1/rpc/environment', {
    method: 'POST', headers: { apikey: environment.publishableKey, 'Content-Profile': 'mirona_api', 'Content-Type': 'application/json' },
    body: '{}', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
  });
  if (!marker.ok || await marker.json() !== environment.environment) throw new Error('Sign-in is unavailable.');
  const storageKey = 'mirona-v2:auth:' + environment.environment + ':' + new URL(environment.url).host +
    (portal === 'student' ? ':student' : '');
  const rememberKey = storageKey + ':remember';
  const storage = {
    getItem: (key: string) => sessionStorage.getItem(key) ?? (localStorage.getItem(rememberKey) === 'yes' ? localStorage.getItem(key) : null),
    setItem(key: string, value: string) {
      const remember = localStorage.getItem(rememberKey) === 'yes';
      (remember ? sessionStorage : localStorage).removeItem(key);
      (remember ? localStorage : sessionStorage).setItem(key, value);
    },
    removeItem(key: string) { sessionStorage.removeItem(key); localStorage.removeItem(key); },
  };
  const client = createClient(environment.url, environment.publishableKey, { auth: {
    storage, storageKey, persistSession: true, autoRefreshToken: true, detectSessionInUrl: portal !== 'student',
  } });
  return { client, storageKey, environment, storage, rememberKey };
}

export type Connection = Awaited<ReturnType<typeof connect>>;
export function rpc(connection: Connection) { return connection.client.schema('mirona_api'); }
export function tables(connection: Connection) { return connection.client.schema('mirona_v2'); }

export function publicStudentRequest(connection: Connection, endpoint: string, args: object, signal?: AbortSignal) {
  return fetch(connection.environment.url + '/rest/v1/rpc/' + endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Profile': 'mirona_api',
      apikey: connection.environment.publishableKey },
    body: JSON.stringify(args), credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
  });
}

export function studentAuthRequest(connection: Connection, body: object) {
  const key = connection.environment.publishableKey;
  return fetch(connection.environment.url + '/functions/v1/mirona-auth', {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key,
      ...(key.startsWith('ey') && { Authorization: 'Bearer ' + key }) },
    credentials: 'omit', cache: 'no-store', redirect: 'error', body: JSON.stringify(body),
  });
}

export async function installStudentSession(connection: Connection, result: Response, remember: boolean) {
  if (!result.ok) throw new Error('Sign-in unsuccessful.');
  const session = await result.json();
  if (typeof session?.access_token !== 'string' || typeof session?.refresh_token !== 'string') throw new Error('Sign-in unsuccessful.');
  if (remember) localStorage.setItem(connection.rememberKey, 'yes');
  else localStorage.removeItem(connection.rememberKey);
  try {
    const { error } = await connection.client.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
    if (error) throw error;
  } catch (error) {
    connection.storage.removeItem(connection.storageKey);
    localStorage.removeItem(connection.rememberKey);
    throw error;
  }
}

export async function closeSession(connection: Connection) {
  let revoked = false;
  try { revoked = !(await rpc(connection).rpc('close_session')).error; } catch { /* Provider logout still runs. */ }
  try {
    const result = await connection.client.auth.signOut({ scope: 'local' });
    revoked ||= !result.error;
  } catch { /* Local cleanup below still runs. */ }
  connection.storage.removeItem(connection.storageKey);
  connection.storage.removeItem(connection.storageKey + '-code-verifier');
  localStorage.removeItem(connection.rememberKey);
  return revoked;
}

export function label(environment: AuthEnvironment) {
  return environment.environment === 'local' ? 'Local' : 'Staging';
}
