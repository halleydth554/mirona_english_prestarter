import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { bodyBytes, checked, checkUploadRoot, chunkBytes, driveClient, driveToken, googleJson, privateFile, receivedBytes, Rejected,
  resumableLocation, supported, uploadLength, validContainer } from './drive.ts';
import type { DriveObject } from './drive.ts';

import { hostedOrigin, hostedProjectRef } from '../_shared/hosted.ts';

const env = (key: string) => Deno.env.get(key) ?? '';
function backendSettings() {
  const mode = env('MIRONA_ENVIRONMENT');
  const rawUrl = env('SUPABASE_URL');
  const web = env('MIRONA_WEB_ORIGIN');
  const anon = env('SUPABASE_ANON_KEY');
  const service = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!rawUrl || !web || !anon || !service) return;
  try {
    const url = new URL(rawUrl), origin = new URL(web);
    if (origin.origin !== web || url.pathname !== '/' || url.username || url.password || url.search || url.hash) return;
    const loopback = (host: string) => ['127.0.0.1', 'localhost'].includes(host);
    if (!(mode === 'local' && url.protocol === 'http:' && (url.hostname === 'kong' || loopback(url.hostname)) && loopback(origin.hostname)) &&
        !(mode === 'staging' && env('MIRONA_HOSTED_PROJECT_REF') === hostedProjectRef &&
          web === hostedOrigin && url.origin === 'https://' + hostedProjectRef + '.supabase.co')) return;
    return { mode, url: url.origin, web, anon, service };
  } catch { return; }
}
const config = backendSettings();
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type VideoRow = { id: string; class_id: string; student_id: string; lesson_id: string; file_name: string; file_size: number;
  mime_type: string; status: string; drive_file_id: string | null; drive_folder_id: string | null; session_uri: string | null; max_seconds: number | null };
type Drive = ReturnType<typeof driveClient>;
type Rpc = ReturnType<ReturnType<typeof createClient>['schema']>;
type Context = { db: Rpc; caller: Rpc; org: string; id: string; key?: string; drive: Drive; quota: number | undefined };
let cached: { token: string; expires: number } | undefined;

async function google(setup = false) {
  const client = env('MIRONA_VIDEO_GOOGLE_CLIENT_ID'), secret = env('MIRONA_VIDEO_GOOGLE_CLIENT_SECRET');
  const refresh = env('MIRONA_VIDEO_GOOGLE_REFRESH_TOKEN'), owner = env('MIRONA_VIDEO_OWNER_EMAIL').trim().toLowerCase();
  if (!client || !secret || !refresh || !owner) throw new Rejected(503, 'Google Drive setup is not complete. Ask your teacher.');
  if (!cached || cached.expires <= Date.now() + 30_000) {
    const form = new URLSearchParams({ client_id: client, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' });
    const tokenReply = await fetch('https://oauth2.googleapis.com/token', {
      method:'POST', body:form, redirect:'error', signal:AbortSignal.timeout(20_000),
    });
    const response = await driveToken(tokenReply, setup);
    if (!response.access_token || !Number.isFinite(response.expires_in) ||
      (response.scope && response.scope.trim() !== 'https://www.googleapis.com/auth/drive.file'))
      throw new Rejected(503, 'Drive requires the drive.file permission.');
    cached = { token: response.access_token, expires: Date.now() + 1000 * response.expires_in };
  }
  const drive = driveClient(cached.token);
  const aboutReply = await drive.about();
  if (setup && !aboutReply.ok) {
    if (aboutReply.status === 401 || aboutReply.status === 403) {
      throw new Rejected(503, 'Google accepted the OAuth token but denied Drive access. Check that the Google Drive API is enabled and the school owner authorized drive.file.');
    }
    throw new Rejected(503, 'Google could not verify the Drive account. Retry Verify private Google Drive.');
  }
  const about = await googleJson<{ user: { emailAddress: string }; storageQuota?: { limit?: string; usage?: string } }>(aboutReply);
  if (about.user?.emailAddress?.toLowerCase() !== owner) throw new Rejected(503, 'The configured Drive owner could not be verified.');
  const quota = about.storageQuota?.limit ? Number(about.storageQuota.limit) - Number(about.storageQuota.usage ?? 0) : undefined;
  return { drive, quota };
}

function checkTechnicalSize(size: number) {
  const technical = env('MIRONA_VIDEO_MAX_BYTES');
  if (technical && (!/^\d+$/.test(technical) || !Number.isSafeInteger(Number(technical)) || Number(technical)<=0))
    throw new Rejected(503,'Video size configuration is unavailable.');
  if (technical && size > Number(technical)) throw new Rejected(413,'This video exceeds the configured technical upload limit.');
}

async function folder(db: Rpc, org: string, drive: Drive, key: string, name: string, parent?: string) {
  const args = { p_org: org, p_key: key };
  let id = checked(await db.rpc('video_folder', args)) as string | null;
  if (!id) id = checked(await db.rpc('video_folder', { ...args, p_candidate: await drive.generate() })) as string;
  let info = await drive.metadata(id);
  if (!info) {
    const result = await drive.createFolder(id, name, parent, key);
    if (!result.ok && result.status !== 409) await googleJson(result);
    await result.body?.cancel();
    info = await drive.metadata(id);
  }
  if (!info || info.trashed || info.mimeType !== 'application/vnd.google-apps.folder' ||
      info.appProperties?.mironaFolder !== key || !privateFile(info) || (parent && !info.parents?.includes(parent)))
    throw new Rejected(503, 'The submission folder is not private or is unavailable.');
  return id;
}

async function submissionsFolder(db: Rpc, org: string, drive: Drive) {
  const envName = config!.mode;
  const selected = env('MIRONA_VIDEO_ROOT_FOLDER_ID').trim();
  if (selected) {
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(selected)) throw new Rejected(503, 'The configured Drive folder ID is invalid.');
    checkUploadRoot(await drive.metadata(selected));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(envName + '/' + selected));
    const prefix = Array.from(new Uint8Array(hash).slice(0, 16), b => b.toString(16).padStart(2,'0')).join('');
    return { id: await folder(db, org, drive, prefix + '/submissions', 'Student Submissions', selected), prefix };
  }
  const root = await folder(db, org, drive, envName + '/root', envName === 'local' ? 'Mirona English Pre-starter (Standalone local test)' : 'Mirona English Pre-starter (Staging)');
  return { id: await folder(db, org, drive, envName + '/submissions', 'Student Submissions', root), prefix: envName };
}

async function assignmentFolder({ db, org, drive }: Context, row: VideoRow) {
  const root = await submissionsFolder(db, org, drive);
  const classKey = root.prefix + '/class/' + row.class_id;
  const group = await folder(db, org, drive, classKey, row.class_id, root.id);
  const studentKey = classKey + '/' + row.student_id;
  const learner = await folder(db, org, drive, studentKey, row.student_id, group);
  const lessonKey = studentKey + '/' + row.lesson_id;
  // appProperties values have a provider length limit. The lookup key is no longer than the single stable ID digest.
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lessonKey));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
  return await folder(db, org, drive, digest, row.lesson_id, learner);
}

async function access({ caller, org, id, key }: Omit<Context, 'drive' | 'quota' | 'db'>, action: string) {
  if (checked(await caller.rpc('video_access', { p_org: org, p_id: id, p_action: action, ...(key && { p_key: key }) })) !== true)
    throw new Rejected(403, 'You do not have access to this video action.');
}

async function withUploadLease<T>({ db, org, id }: Context, action: 'upload' | 'remove',
  operation: (row: VideoRow, save: (state: string, extra?: Record<string, unknown>) => Promise<void>) => Promise<T>) {
  const args = { p_org: org, p_id: id, p_lease: crypto.randomUUID() };
  const row = checked(await db.rpc('video_claim', { ...args, p_action: action })) as VideoRow | null;
  if (!row) throw new Rejected(409, 'A video action is already running. Try again shortly.');
  let activeUri = row.session_uri;
  const save = async (state: string, extra: Record<string, unknown> = {}) => {
    if (checked(await db.rpc('video_save_transport', { ...args, p_state: state, ...extra })) !== true)
      throw new Rejected(409, 'Video access or upload state changed.');
    if (state === 'uploading' || state === 'failed') activeUri = typeof extra.p_uri === 'string' ? extra.p_uri : null;
  };
  try { return await operation(row, save); }
  catch (error) {
    if (action === 'upload') await Promise.resolve(db.rpc('video_save_transport', {
      ...args, p_state: 'failed', p_uri: activeUri,
    })).catch(() => {});
    throw error;
  }
  finally { await db.rpc('video_save_transport', { ...args, p_state: 'release' }); }
}

function verifyFile(info: DriveObject, row: VideoRow) {
  if (info.id !== row.drive_file_id || info.name !== row.file_name || info.trashed || !privateFile(info) ||
    info.appProperties?.mironaSubmission !== row.id || !row.drive_folder_id || !info.parents?.includes(row.drive_folder_id) ||
    info.mimeType !== row.mime_type || Number(info.size) !== row.file_size)
    throw new Rejected(409, 'Drive could not confirm this private video. Ask your teacher.');
}

async function finalize(context: Context, row: VideoRow, info: DriveObject,
  save: (state: string, extra?: Record<string, unknown>) => Promise<void>) {
  verifyFile(info, row);
  const duration = Number(info.videoMediaMetadata?.durationMillis) / 1000;
  if (row.max_seconds !== null) {
    if (!(duration > 0)) return { id: row.id, offset: row.file_size, status: 'verifying' };
    if (duration > row.max_seconds) {
      await save('failed', { p_uri: row.session_uri });
      throw new Rejected(413, 'This video is longer than the assignment allows. Cancel it and choose a shorter video.');
    }
  }
  await access(context, 'upload');
  await save('submitted', { ...(duration > 0 && { p_duration: duration }), p_url: 'https://drive.google.com/file/d/' + info.id + '/view' });
  return { id: row.id, offset: row.file_size, status: 'submitted' };
}

async function resume(context: Context) {
  await access(context, 'upload');
  return await withUploadLease(context, 'upload', async (row, save) => {
    const { drive, quota } = context;
    checkTechnicalSize(row.file_size);
    if (row.drive_file_id) {
      const file = await drive.metadata(row.drive_file_id);
      if (file) return await finalize(context, row, file, save);
    }
    if (row.session_uri) {
      const progress = await drive.probe(row.session_uri, row.file_size);
      if (progress.status === 308) {
        const offset = receivedBytes(progress.headers.get('Range'), row.file_size);
        if (row.status === 'failed') await save('uploading', { p_uri: row.session_uri });
        return { id: row.id, status: 'uploading', offset };
      }
      if (progress.ok) {
        const file = await drive.metadata(row.drive_file_id!);
        if (file) return await finalize(context, row, file, save);
      }
      if (![404, 410].includes(progress.status)) throw new Rejected(503, 'The upload could not be resumed. Try again.');
    }
    if (quota !== undefined && quota < row.file_size) throw new Rejected(413, 'Google Drive does not have enough storage for this video.');
    const parent = row.drive_folder_id ?? await assignmentFolder(context, row);
    const file = row.drive_file_id ?? await drive.generate();
    // Persist the generated ID before contacting Drive. Retries can reconcile a completed upload by ID.
    await save('uploading', { p_file: file, p_folder: parent });
    const response = await drive.start(file, row.file_name, row.mime_type, row.file_size, parent, row.id);
    if (!response.ok) await googleJson(response);
    const uri = resumableLocation(response.headers.get('Location'));
    try { await save('uploading', { p_file: file, p_folder: parent, p_uri: uri }); }
    catch (error) { await drive.cancel(uri).catch(() => {}); throw error; }
    return { id: row.id, status: 'uploading', offset: 0 };
  });
}

async function chunk(context: Context, request: Request) {
  await access(context, 'upload');
  return await withUploadLease(context, 'upload', async (row, save) => {
    checkTechnicalSize(row.file_size);
    const offsetValue = request.headers.get('x-video-offset');
    const offset = offsetValue && /^\d+$/.test(offsetValue) ? Number(offsetValue) : NaN;
    if (!row.session_uri || !row.drive_file_id) throw new Rejected(409, 'Resume the video upload first.');
    const length = uploadLength(offset, row.file_size);
    const bytes = await bodyBytes(request, length);
    if (bytes.length !== length || (offset === 0 && !validContainer(bytes, row.mime_type)))
      throw new Rejected(400, 'This block does not match a supported video file.');
    const response = await context.drive.send(row.session_uri, row.file_size, offset, row.mime_type, bytes);
    if (response.status === 308) return { id: row.id, status: 'uploading', offset: receivedBytes(response.headers.get('Range'), row.file_size) };
    if (!response.ok) throw new Rejected(503, 'The upload was interrupted. Retry to continue.');
    const file = await context.drive.metadata(row.drive_file_id);
    if (!file) throw new Rejected(503, 'Drive has not confirmed the video yet. Try again.');
    return await finalize(context, row, file, save);
  });
}

async function remove(context: Context, action: 'cancel' | 'delete') {
  const { drive } = context;
  await access(context, action);
  return await withUploadLease(context, 'remove', async (row, save) => {
    if (row.session_uri) {
      const result = await drive.cancel(row.session_uri);
      if (!result.ok && ![404, 410, 499].includes(result.status)) {
        const probe = await drive.probe(row.session_uri, row.file_size);
        if (!probe.ok && ![404, 410].includes(probe.status))
          throw new Rejected(503, 'The removal is pending. Retry when Drive is available.');
      }
    }
    if (row.drive_file_id) {
      const info = await drive.metadata(row.drive_file_id);
      if (info && !info.trashed) {
        if (!info.ownedByMe || info.appProperties?.mironaSubmission !== row.id)
          throw new Rejected(409, 'The referenced file could not be verified for removal.');
        const result = await googleJson<DriveObject>(await drive.trash(row.drive_file_id));
        if (!result.trashed) throw new Rejected(503, 'Drive did not confirm removal.');
      }
    }
    await save('deleted');
    return { status: 'deleted' };
  });
}

const cors = (origin: string) => new Headers({
  'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, range, x-video-offset, x-video-org, x-video-submission, x-video-key',
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin',
});
Deno.serve(async request => {
  const origin = request.headers.get('origin');
  if (!config || origin !== config.web) return new Response(null, { status: 403 });
  const reply = (body: unknown, status = 200) => {
    const headers = cors(origin);
    headers.set('Content-Type','application/json');
    return new Response(JSON.stringify(body), { status, headers });
  };
  if (request.method === 'OPTIONS') return reply({});
  if (request.method !== 'POST') return reply({ error: 'This action is unavailable.' }, 405);
  try {
    const token = request.headers.get('authorization')?.match(/^Bearer (ey[A-Za-z0-9._-]+)$/)?.[1];
    if (!token) throw new Rejected(401, 'Sign in before opening school videos.');
    const action = new URL(request.url).pathname.split('/').at(-1);
    if (!action || !['setup','begin','resume','chunk','read','download','cancel','delete'].includes(action))
      throw new Rejected(404, 'Unknown video action.');
    const client = createClient(config.url,config.anon,{ auth, global:{ headers:{ Authorization:'Bearer '+token } } });
    const user = await client.auth.getUser(token);
    if (user.error || !user.data.user) throw new Rejected(401,'Sign in before opening school videos.');
    const caller = client.schema('mirona_api');
    const db = createClient(config.url,config.service,{ auth }).schema('mirona_api');
    if (checked(await db.rpc('environment')) !== config.mode) throw new Rejected(503,'School video is unavailable.');
    const org = request.headers.get('x-video-org') ?? '';
    let id = request.headers.get('x-video-submission') ?? '';
    const key = request.headers.get('x-video-key') ?? undefined;
    if (!uuid.test(org) || (action !== 'setup' && action !== 'begin' && !uuid.test(id)) || (key && !uuid.test(key)))
      throw new Rejected(400,'Invalid video request.');
    if (action === 'setup') {
      if (checked(await caller.rpc('video_admin',{ p_org:org })) !== true) throw new Rejected(403,'Administrator access required.');
      const { drive } = await google(true);
      await submissionsFolder(db,org,drive);
      if (checked(await db.rpc('video_drive_ready',{p_org:org})) !== true)
        throw new Rejected(409,'Save the guardian consent policy before checking Drive.');
      return reply({ connected:true });
    }
    if (action === 'begin') {
      let input: { assignment: string; source: string; mime: string; size: number };
      try { input = JSON.parse(new TextDecoder().decode(await bodyBytes(request,4096))); }
      catch { throw new Rejected(400,'Invalid video details.'); }
      if (!input || !uuid.test(input.assignment) || !key || !supported.includes(input.mime) ||
          !['camera','upload'].includes(input.source) || !Number.isSafeInteger(input.size) || input.size <= 0)
        throw new Rejected(400,'Choose a supported video.');
      checkTechnicalSize(input.size);
      const provider = await google();
      // Check available quota before reserving a database row.
      if (provider.quota !== undefined && provider.quota < input.size) throw new Rejected(413,'Google Drive does not have enough storage for this video.');
      id = checked(await caller.rpc('video_reserve',{ p_org:org,p_assignment:input.assignment,p_source:input.source,
        p_mime:input.mime,p_size:input.size,p_key:key }), 'Permission, consent, or the video assignment limit prevented this upload.') as string;
      return reply({ id, status:'pending', offset:0 });
    }
    const permitted = action==='read'||action==='download' ? 'read' : action==='cancel'||action==='delete' ? action : 'upload';
    await access({ caller,org,id,key },permitted);
    if (action==='cancel'||action==='delete')
      checked(await caller.rpc('video_request_removal',{p_org:org,p_id:id,p_action:action}));
    const provider = await google();
    const context = { db,caller,org,id,key,...provider };
    if (action==='resume') return reply(await resume(context));
    if (action==='chunk') return reply(await chunk(context,request));
    if (action==='cancel'||action==='delete') return reply(await remove(context,action));
    const entry = checked(await db.rpc('video_drive_object',{p_org:org,p_id:id}));
    if (!entry?.file) throw new Rejected(404,'This video is unavailable.');
    const file = await context.drive.metadata(entry.file);
    if (!file) throw new Rejected(404,'This video is unavailable.');
    verifyFile(file, { id, drive_file_id:entry.file, drive_folder_id:entry.folder,
      file_name:entry.name, mime_type:entry.mime, file_size:entry.size } as VideoRow);
    await access(context,'read');
    const range = request.headers.get('Range') ?? undefined;
    if (range && !/^bytes=\d+-(?:\d+)?$/.test(range)) throw new Rejected(416,'Invalid video range.');
    const stream = await context.drive.download(entry.file,range);
    if (!stream.ok || !stream.body) throw new Rejected(503,'This video could not be opened.');
    const headers = cors(origin);
    headers.set('Content-Type',entry.mime);
    headers.set('Content-Disposition',(action==='download' ? 'attachment' : 'inline')+'; filename="'+entry.name+'"');
    for (const name of ['Content-Range','Accept-Ranges','Content-Length']) {
      const value = stream.headers.get(name);
      if (value) headers.set(name,value);
    }
    return new Response(stream.body,{status:stream.status,headers});
  } catch (error) {
    return error instanceof Rejected ? reply({error:error.message},error.status) :
      reply({error:'The video service is temporarily unavailable. Try again.'},503);
  }
});
