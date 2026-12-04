import { useEffect, useState } from 'react';
import type { Connection, Identity } from '../auth/client';

export interface SchoolWorkspaceProps { connection: Connection; identity: Identity }
export type SchoolWorld = { lesson_id: string; version_id: string; version: number; lesson_slug: string; title: string; summary: string; lesson_number: number;
  assigned?: number; completed?: number; cover_bucket?: string; cover_key?: string; local_review_key?: string };

export function useSchoolData<T>(key: string, task: (signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: boolean }>();
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!key) return;
    const request = new AbortController();
    void task(request.signal).then(reply => {
      if (!request.signal.aborted) setResult(reply.error ? { key, error: true } : { key, data: reply.data as T });
    }, () => { if (!request.signal.aborted) setResult({ key, error: true }); });
    return () => request.abort();
  }, [key, refresh]);
  return { ...(result?.key === key ? result : {}), reload: () => { setResult(undefined); setRefresh(n => n + 1); } };
}
