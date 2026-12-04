import hosted from './hosted-profile.json';

export interface AuthEnvironment {
  environment: 'local' | 'staging';
  url: string;
  publishableKey: string;
}

function publicKey(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2048) return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(value)) return true;
  const parts = value.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  try { return JSON.parse(atob(parts[1]!.replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon'; }
  catch { return false; }
}

export function authEnvironment(value: unknown): AuthEnvironment | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const { environment, url, publishableKey, webOrigin } = value as Record<string, unknown>;
  if (typeof url !== 'string' || !publicKey(publishableKey)) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') return undefined;
    if (environment === 'local' && parsed.protocol === 'http:' && ['127.0.0.1','localhost'].includes(parsed.hostname) &&
      parsed.port && Number(parsed.port) >= 1024) return { environment, url: parsed.origin, publishableKey };
    if (environment === 'staging' && parsed.origin === hosted.url && webOrigin === hosted.origin)
      return { environment, url: parsed.origin, publishableKey };
  } catch { return undefined; }
}
