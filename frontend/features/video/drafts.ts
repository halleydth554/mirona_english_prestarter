import { request, transact } from '../../services/indexed-db';
import type { Source } from './client';

export type VideoDraft = { file: Blob; source: Source; key: string; id?: string };

async function storeDraft<T>(mode: IDBTransactionMode, action: (table: IDBObjectStore) => IDBRequest<T>) {
  const open = indexedDB.open('mirona-private-video-drafts', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('drafts');
  const db = await request(open);
  try { return await transact(db, ['drafts'], mode, tx => request(action(tx.objectStore('drafts')))); }
  finally { db.close(); }
}
export const loadVideoDraft = (key: string): Promise<VideoDraft | undefined> => storeDraft('readonly', table => table.get(key));
export const saveVideoDraft = (key: string, draft: VideoDraft) => storeDraft('readwrite', table => table.put(draft, key));
export const discardVideoDraft = (key: string) => storeDraft('readwrite', table => table.delete(key));
