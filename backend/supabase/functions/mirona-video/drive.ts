const folderMime = 'application/vnd.google-apps.folder';
export const driveFields = 'id,name,mimeType,size,parents,trashed,ownedByMe,permissions(id,role,type),videoMediaMetadata(durationMillis),appProperties,webViewLink';
export const supported = ['video/webm', 'video/mp4', 'video/quicktime'];
export const chunkBytes = 1024 * 1024;
const api = 'https://www.googleapis.com/drive/v3';
const uploadApi = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable';

export class Rejected extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export function checked<T>(value: { data: T; error: unknown }, message = 'This action is unavailable.') {
  if (value.error) throw new Rejected(403, message);
  return value.data;
}

export function resumableLocation(raw: string | null) {
  const url = raw && new URL(raw);
  if (!url || url.origin !== 'https://www.googleapis.com' || !/^\/upload\/drive\/v3\/files(?:\/[A-Za-z0-9_-]+)?$/.test(url.pathname) ||
      url.username || url.password || url.hash || !url.searchParams.get('upload_id')) {
    throw new Rejected(503, 'Drive could not open a secure upload.');
  }
  return url.href;
}

export function receivedBytes(range: string | null, total: number) {
  if (!range) return 0;
  const match = /^bytes=0-(\d+)$/.exec(range);
  const offset = match ? Number(match[1]) + 1 : NaN;
  if (!Number.isSafeInteger(offset) || offset > total) throw new Rejected(503, 'Drive returned an invalid upload position.');
  return offset;
}

export function uploadLength(offset: number, total: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= total || offset % (256 * 1024) !== 0)
    throw new Rejected(409, 'Refresh the upload position and try again.');
  return Math.min(chunkBytes, total - offset);
}

export function privateFile(row: { ownedByMe?: boolean; permissions?: { role: string; type: string }[] }) {
  return row.ownedByMe === true && row.permissions?.length === 1 && row.permissions[0]?.role === 'owner' && row.permissions[0]?.type === 'user';
}

export function validContainer(data: Uint8Array, mime: string) {
  if (mime === 'video/webm') return data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3;
  return data.length >= 12 && String.fromCharCode(...data.subarray(4, 8)) === 'ftyp';
}

export async function bodyBytes(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const data = new Uint8Array(limit);
  let count = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return data.subarray(0, count);
      if (count + value.length > limit) {
        await reader.cancel();
        throw new Rejected(413, 'The upload block exceeds the technical limit.');
      }
      data.set(value, count); count += value.length;
    }
  } finally { reader.releaseLock(); }
}

export type DriveObject = {
  id: string; name: string; mimeType: string; size?: string; trashed: boolean; ownedByMe: boolean; parents?: string[];
  permissions?: { role: string; type: string }[]; appProperties?: Record<string,string>;
  videoMediaMetadata?: { durationMillis?: string }; webViewLink?: string;
};

export async function googleJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    if (response.status === 403 || response.status === 429) throw new Rejected(503, 'Drive access or quota is unavailable. Ask your teacher.');
    throw new Rejected(503, 'Google Drive is temporarily unavailable.');
  }
  return await response.json();
}

export function driveClient(token?: string) {
  const call = (url: string, init: RequestInit = {}, stream = false) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('Authorization', 'Bearer ' + token);
    return fetch(url, { ...init, headers, redirect: 'manual',
      ...(!stream && { signal: AbortSignal.timeout(20_000) }) });
  };
  const metadata = async (id: string) => {
    const result = await call(api + '/files/' + encodeURIComponent(id) + '?fields=' + driveFields);
    return result.status === 404 ? null : googleJson<DriveObject>(result);
  };
  const generate = async () => {
    const output = await googleJson<{ ids: string[] }>(await call(api + '/files/generateIds?count=1&space=drive'));
    if (!output.ids[0]) throw new Rejected(503, 'Drive could not reserve the file.');
    return output.ids[0];
  };
  return {
    metadata, generate,
    about: () => call(api + '/about?fields=user(emailAddress),storageQuota(limit,usage)'),
    createFolder: (id: string, name: string, parent: string | undefined, key: string) =>
      call(api + '/files', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name, mimeType: folderMime, parents: [parent ?? 'root'], appProperties: { mironaFolder: key } }) }),
    start: (id: string, name: string, mime: string, size: number, parent: string, submission: string) =>
      call(uploadApi, { method: 'POST', headers: { 'Content-Type': 'application/json',
        'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
        body: JSON.stringify({ id, name, mimeType: mime, parents: [parent], appProperties: { mironaSubmission: submission } }) }),
    probe: (uri: string, total: number) => call(resumableLocation(uri), {
      method: 'PUT', headers: { 'Content-Range': 'bytes */' + total }, body: new Uint8Array(),
    }),
    send: (uri: string, total: number, offset: number, mime: string, body: Uint8Array) => call(resumableLocation(uri), {
      method: 'PUT', headers: { 'Content-Type': mime, 'Content-Range': 'bytes ' + offset + '-' + (offset + body.length - 1) + '/' + total },
      body: body as Uint8Array<ArrayBuffer>,
    }),
    cancel: (uri: string) => call(resumableLocation(uri), { method: 'DELETE' }),
    trash: (id: string) => call(api + '/files/' + encodeURIComponent(id) + '?fields=id,trashed', { method: 'PATCH',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }),
    download: (id: string, range?: string) => call(api + '/files/' + encodeURIComponent(id) + '?alt=media',
      { headers: range ? { Range: range } : {} }, true),
  };
}
