import { pinSessionContext, practiceDay, restoreSession, sameChallenge, transition } from '../domain/session';
import type { Session, SessionCommand, SessionHeader, SessionRecord } from '../domain/session';
import type { ValidationContext } from '../domain/questions/schema';
import { id, integer, oneOf, record } from '../domain/questions/validation';
import { rewards } from '../domain/practice-progress';
import type { CollectionDefinition, RewardEvent } from '../domain/practice-progress';
import { InvalidSnapshot, StorageConflict } from './storage';
import { request, transact } from './indexed-db';

type Stored = { session: Session; record: SessionRecord; earned?: readonly RewardEvent[] };
export const practiceDatabase = 'mirona-v2-practice';
const store = 'practice-sessions';
const recovery = 'quarantine';
const ledger = 'reward-events';
const slot = (profile: string, id: string) => [profile, id];

const connections = new Map<string, Promise<IDBDatabase>>();
function database(name: string) {
  const cached = connections.get(name);
  if (cached) return cached;
  const pending = new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name, 2);
    open.onupgradeneeded = event => {
      if (event.oldVersion === 0) {
        open.result.createObjectStore(store, { keyPath: ['header.profileId', 'header.id'] }).createIndex('profile', 'header.profileId');
        open.result.createObjectStore(recovery, { keyPath: 'key' });
      }
      open.result.createObjectStore(ledger, { keyPath: ['profileId', 'event.id'] }).createIndex('profile', 'profileId');
    };
    open.onblocked = () => reject(new Error('Close other practice tabs and try again.'));
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => { db.close(); connections.delete(name); };
      resolve(db);
    };
  });
  connections.set(name, pending);
  void pending.catch(() => { if (connections.get(name) === pending) connections.delete(name); });
  return pending;
}

const rewardRow = (value: unknown): value is { event: RewardEvent } => record(value) && record(value.event) &&
  typeof value.event.id === 'string' && id(value.event.sessionId) && id(value.event.curriculumId) && id(value.event.lessonId) &&
  integer(value.event.at) && typeof value.event.title === 'string' &&
  oneOf(value.event.type, ['star', 'effort', 'collectible', 'badge', 'milestone', 'improvement']);
async function awardList(table: IDBObjectStore, profile: string) {
  const values: unknown[] = await request(table.index('profile').getAll(profile));
  return values.filter(rewardRow).map(row => row.event);
}

export function practiceStorage(context: ValidationContext, source: 'lab' | 'published',
  collections: Readonly<Record<string, CollectionDefinition | undefined>> = {}) {
  const dbName = source === 'lab' ? practiceDatabase + '-lab' : practiceDatabase;
  async function run<T>(mode: IDBTransactionMode, work: (table: IDBObjectStore, archived: IDBObjectStore, awards: IDBObjectStore) => Promise<T>) {
    const db = await database(dbName);
    return transact(db, [store, recovery, ledger], mode, tx => work(tx.objectStore(store), tx.objectStore(recovery), tx.objectStore(ledger)));
  }
  const decode = (value: unknown, profile: string) => restoreSession(value, profile, context, source);
  return {
    list: (profile: string) => run('readonly', async (table, _archived, awards) => {
      const [values, earned] = await Promise.all([request(table.index('profile').getAll(profile)), awardList(awards, profile)]);
      const items: Stored[] = [];
      const unavailable: string[] = [];
      for (const value of values) {
        const row = decode(value, profile);
        if (row) items.push(row);
        else if (record(value) && record(value.header) && typeof value.header.id === 'string') unavailable.push(value.header.id);
      }
      return { items: items.sort((a, b) => b.session.updatedAt - a.session.updatedAt), unavailable, earned };
    }),
    create: (header: SessionHeader) => run('readwrite', async table => {
      if (header.assignment) {
        const rows: unknown[] = await request(table.index('profile').getAll(header.profileId));
        const same = rows.flatMap(value => {
          const loaded = decode(value, header.profileId);
          return loaded && sameChallenge(loaded.record.header.assignment, header.assignment) ? [loaded] : [];
        });
        const existing = same.find(row => row.session.status !== 'completed' && row.session.status !== 'abandoned') ??
          (!header.assignment.allowRetakes ? same.find(row => row.session.status === 'completed') : undefined);
        if (existing) return existing;
      }
      if (header.settings.mode === 'daily') {
        const rows: unknown[] = await request(table.index('profile').getAll(header.profileId));
        for (const value of rows) {
          const row = decode(value, header.profileId);
          if (!row) continue;
          const existing = row.record.header;
          if (existing?.settings.mode === 'daily' && existing.curriculumId === header.curriculumId &&
              existing.lessonVersionId === header.lessonVersionId && practiceDay(existing.createdAt) === practiceDay(header.createdAt) &&
              row.session.status !== 'abandoned') return row;
        }
      }
      const journal: SessionCommand[] = [{ type: 'prepare', at: header.createdAt }, { type: 'start', at: header.createdAt }];
      const saved: SessionRecord = { header: { ...header, pinnedContext: source === 'published' ? pinSessionContext(header, context) : undefined },
        journal, revision: 1 };
      const loaded = decode(saved, header.profileId);
      if (!loaded) throw new InvalidSnapshot();
      await request(table.add(saved));
      return loaded;
    }),
    append: (previous: Stored, commands: readonly SessionCommand[]) => run('readwrite', async (table, _archived, awards) => {
      const header = previous.record.header;
      const stored: unknown = await request(table.get(slot(header.profileId, header.id)));
      if (!record(stored) || stored.revision !== previous.record.revision) throw new StorageConflict();
      let session = previous.session;
      for (const command of commands) {
        const updated = transition(session, command);
        if (!updated) throw new InvalidSnapshot();
        session = updated;
      }
      if (session.status === 'submitting') throw new InvalidSnapshot();
      const updated = { ...previous.record, revision: previous.record.revision + 1, journal: [...previous.record.journal, ...commands] };
      if (updated.journal.length > 12_000) throw new Error('This practice trail is full. Start a fresh trail.');
      let earned: RewardEvent[] = [];
      if (session.status === 'completed' && previous.session.status !== 'completed') {
        const [all, frozen] = await Promise.all([request(table.index('profile').getAll(header.profileId)), awardList(awards, header.profileId)]);
        const history = all.flatMap(row => {
          const old = decode(row, header.profileId)?.session;
          return old?.status === 'completed' ? [old] : [];
        });
        earned = rewards([...history, session], collections, frozen);
        for (const event of earned) await request(awards.add({ profileId: header.profileId, event }));
      }
      await request(table.put(updated));
      return { session, record: updated, earned };
    }),
    quarantine: (profile: string, id: string) => run('readwrite', async (table, archived) => {
      const key = slot(profile, id);
      const previous: unknown = await request(table.get(key));
      if (previous === undefined) return;
      if (decode(previous, profile)) throw new StorageConflict();
      await request(archived.add({ key, previous }));
      await request(table.delete(key));
    }),
  };
}

export type PracticeStorage = ReturnType<typeof practiceStorage>;
export type StoredPractice = Stored;
