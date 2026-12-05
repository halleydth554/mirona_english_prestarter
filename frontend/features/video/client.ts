import type { Connection } from '../auth/client';

export const acceptedVideo = ['video/webm', 'video/mp4', 'video/quicktime'] as const;
export const videoBlock = 1024 * 1024;
export type Source = 'camera' | 'upload';
export type VideoState = 'pending' | 'uploading' | 'failed' | 'submitted' | 'reviewed' | 'verifying' | 'cancel_pending' | 'delete_pending' | 'deleted';
export type VideoAssignment = {
  id: string; revision: number; published: boolean; title: string; instructions: string; reference_url: string | null;
  camera: boolean; upload: boolean; retakes: boolean; max_seconds: number | null; max_bytes: number | null; due_at: string | null;
};
export type Submission = {
  id: string; assignment_id: string; student_id: string; lesson_id: string; status: VideoState;
  submitted_at: string | null; feedback: string | null; file_size: number;
};
export const videoStatus: Record<VideoState, string> = {
  pending: 'Pending', uploading: 'Uploading', failed: 'Upload failed', submitted: 'Submitted',
  reviewed: 'Reviewed', verifying: 'Waiting for Drive to verify', cancel_pending: 'Cancellation pending',
  delete_pending: 'Deletion pending', deleted: 'Deleted',
};

export async function videoRequest(connection: Connection, org: string, action: string, options: {
  id?: string; key?: string; offset?: number; body?: BodyInit; signal?: AbortSignal;
} = {}) {
  const session = await connection.client.auth.getSession();
  if (!session.data.session?.access_token) throw new Error('Sign in to open school videos.');
  const headers = new Headers({
    Authorization: 'Bearer ' + session.data.session.access_token, apikey: connection.environment.publishableKey,
    'x-video-org': org,
  });
  if (options.id) headers.set('x-video-submission', options.id);
  if (options.key) headers.set('x-video-key', options.key);
  if (options.offset !== undefined) headers.set('x-video-offset', String(options.offset));
  if (options.body) headers.set('Content-Type', typeof options.body === 'string' ? 'application/json' : 'application/octet-stream');
  const response = await fetch(connection.environment.url + '/functions/v1/mirona-video/' + action, {
    method: 'POST', headers, body: options.body, signal: options.signal, redirect: 'error', cache: 'no-store',
  }).catch((error: unknown) => {
    if (options.signal?.aborted) throw error;
    throw new Error('Could not connect to the school video service. Try again or ask your administrator to check the video connection.');
  });
  if (!response.ok) {
    const details = await response.json().catch(() => undefined);
    throw new Error(typeof details?.error === 'string' ? details.error : 'The school video service is unavailable.');
  }
  return response;
}
