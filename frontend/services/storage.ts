import { completedRounds, displayName, firstCorrect, RECORD_VERSION } from '../domain/learning';
import type { Attempt, LocalProfile, ProgressRecord, SessionSnapshot } from '../domain/learning';
import { validSpeakingRates } from '../domain/audio';
import { request, transact } from './indexed-db';

export const databaseName = 'mirona-v2-local';
const stores = ['profiles', 'sessions', 'progress', 'attempts', 'recovery'] as const;
type Store = typeof stores[number];
export type ProfileUpdate = Pick<LocalProfile, 'displayName' | 'preferences'>;

export class StorageConflict extends Error {
  constructor() { super('This record changed in another tab. Reload it before continuing.'); }
}
export class InvalidSnapshot extends Error {
  constructor() { super('This activity could not be restored. You can set the damaged session aside and try again.'); }
}

export interface LearningStorage {
  profiles(): Promise<{ items: LocalProfile[]; skipped: number }>;
  createProfile(name: string): Promise<LocalProfile>;
  updateProfile(profile: LocalProfile, changes: ProfileUpdate): Promise<LocalProfile>;
  overview(profileId: string): Promise<{ sessions: SessionSnapshot[]; progress: ProgressRecord[]; skipped: number }>;
  session(profileId: string, activityId: string): Promise<SessionSnapshot | undefined>;
  saveSession(snapshot: SessionSnapshot): Promise<SessionSnapshot>;
  restartSession(snapshot: SessionSnapshot): Promise<void>;
  recoverSession(profileId: string, activityId: string): Promise<void>;
  attempts(profileId: string): Promise<Attempt[]>;
}

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0;
const date = (value: unknown) => text(value) && Number.isFinite(Date.parse(value));
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const record = (value: unknown): value is Data => object(value) && value.schema === RECORD_VERSION;
const owner = (value: Data) => text(value.profileId) && text(value.lessonId) && integer(value.lessonVersion) && text(value.activityId);
const rounds = (value: unknown): value is SessionSnapshot['rounds'] => Array.isArray(value) && value.every(round =>
  object(round) && Array.isArray(round.answers) && round.answers.length > 0 && round.answers.every((answer: unknown, index: number, all: unknown[]) =>
    object(answer) && text(answer.questionId) && text(answer.selected) && typeof answer.correct === 'boolean' &&
    (!answer.correct || index === all.length - 1)));

function isProfile(value: unknown): value is LocalProfile {
  if (!record(value) || !text(value.id) || !text(value.displayName) || !integer(value.revision) || !object(value.preferences)) return false;
  try {
    const rates = value.preferences.speechRates;
    return displayName(value.displayName) === value.displayName &&
      (value.preferences.speed === 'slow' || value.preferences.speed === 'normal') && typeof value.preferences.effects === 'boolean' &&
      (rates === undefined || (object(rates) && validSpeakingRates(rates.normal, rates.slow)));
  } catch { return false; }
}
function isSession(value: unknown): value is SessionSnapshot {
  return record(value) && owner(value) && text(value.id) && integer(value.revision) &&
    integer(value.activitySize) && value.activitySize > 0 && rounds(value.rounds) &&
    value.rounds.length <= value.activitySize && date(value.updatedAt) &&
    value.rounds.slice(0, -1).every(round => round.answers.at(-1)?.correct);
}
function isProgress(value: unknown): value is ProgressRecord {
  return record(value) && owner(value) && integer(value.total) && value.total > 0 &&
    integer(value.firstCorrect) && value.firstCorrect <= value.total && date(value.updatedAt);
}
function isAttempt(value: unknown): value is Attempt {
  return record(value) && owner(value) && text(value.id) && integer(value.total) && value.total > 0 &&
    rounds(value.rounds) && completedRounds({ rounds: value.rounds }) === value.total &&
    value.firstCorrect === firstCorrect(value.rounds) && date(value.completedAt);
}

export function openLearningStorage(factory: IDBFactory, name = databaseName): Promise<LearningStorage> {
  return new Promise((resolve, reject) => {
    const open = factory.open(name, 1);
    open.onupgradeneeded = () => {
      for (const store of stores) {
        const table = open.result.createObjectStore(store);
        if (store !== 'profiles' && store !== 'recovery') table.createIndex('by-profile', 'profileId');
      }
    };
    open.onblocked = () => reject(new Error('Close other Mirona V2 tabs and try opening storage again.'));
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => db.close();
      resolve(repository(db));
    };
  });
}

const key = (profileId: string, activityId: string) => JSON.stringify([profileId, activityId]);

function repository(db: IDBDatabase): LearningStorage {
  const run = <T>(names: Store[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T>) => transact(db, names, mode, work);
  async function profileRows<T extends { profileId: string }>(
    tx: IDBTransaction, store: Store, id: string, validate: (value: unknown) => value is T,
  ) {
    const rows: unknown[] = await request(tx.objectStore(store).index('by-profile').getAll(id));
    const items = rows.filter(validate).filter(row => row.profileId === id);
    return { items, skipped: rows.length - items.length };
  }
  function checkSession(value: unknown, profileId: string, activityId: string) {
    if (!isSession(value) || value.profileId !== profileId || value.activityId !== activityId) throw new InvalidSnapshot();
    return value;
  }
  return {
    profiles: () => run(['profiles'], 'readonly', async tx => {
      const rows: unknown[] = await request(tx.objectStore('profiles').getAll());
      const items = rows.filter(isProfile);
      return { items, skipped: rows.length - items.length };
    }),
    createProfile: name => run(['profiles'], 'readwrite', async tx => {
      const profile: LocalProfile = {
        schema: RECORD_VERSION, id: crypto.randomUUID(), displayName: displayName(name),
        preferences: { speed: 'normal', effects: true }, revision: 1,
      };
      await request(tx.objectStore('profiles').add(profile, profile.id));
      return profile;
    }),
    updateProfile: (profile, changes) => run(['profiles'], 'readwrite', async tx => {
      const table = tx.objectStore('profiles');
      const previous: unknown = await request(table.get(profile.id));
      if (!isProfile(previous) || previous.revision !== profile.revision) throw new StorageConflict();
      const next = { ...previous, ...changes, displayName: displayName(changes.displayName), revision: previous.revision + 1 };
      if (!isProfile(next)) throw new Error('The profile settings are invalid.');
      await request(table.put(next, next.id));
      return next;
    }),
    overview: profileId => run(['sessions', 'progress'], 'readonly', async tx => {
      const [sessions, progress] = await Promise.all([
        profileRows(tx, 'sessions', profileId, isSession),
        profileRows(tx, 'progress', profileId, isProgress),
      ]);
      return { sessions: sessions.items, progress: progress.items, skipped: sessions.skipped + progress.skipped };
    }),
    session: (profileId, activityId) => run(['sessions'], 'readonly', async tx => {
      const saved: unknown = await request(tx.objectStore('sessions').get(key(profileId, activityId)));
      return saved === undefined ? undefined : checkSession(saved, profileId, activityId);
    }),
    saveSession: snapshot => run(['profiles', 'sessions', 'attempts', 'progress'], 'readwrite', async tx => {
      if (!isSession(snapshot)) throw new InvalidSnapshot();
      const { profileId, activityId, activitySize, lessonId, lessonVersion } = snapshot;
      const profile: unknown = await request(tx.objectStore('profiles').get(profileId));
      if (!isProfile(profile)) throw new StorageConflict();
      const table = tx.objectStore('sessions');
      const slot = key(profileId, activityId);
      const stored: unknown = await request(table.get(slot));
      const previous = stored === undefined ? undefined : checkSession(stored, profileId, activityId);
      if ((previous?.revision ?? 0) !== snapshot.revision ||
          (previous && (previous.id !== snapshot.id || completedRounds(previous) === previous.activitySize))) throw new StorageConflict();
      const next = { ...snapshot, revision: snapshot.revision + 1 };
      await request(table.put(next, slot));
      if (completedRounds(next) === activitySize) {
        const progress: ProgressRecord = {
          schema: RECORD_VERSION, profileId, lessonId, lessonVersion, activityId,
          firstCorrect: firstCorrect(next.rounds), total: activitySize, updatedAt: next.updatedAt,
        };
        const attempt: Attempt = { ...progress, id: next.id, rounds: next.rounds, completedAt: next.updatedAt };
        await Promise.all([
          request(tx.objectStore('attempts').add(attempt, key(profileId, next.id))),
          request(tx.objectStore('progress').put(progress, slot)),
        ]);
      }
      return next;
    }),
    restartSession: snapshot => run(['sessions'], 'readwrite', async tx => {
      const table = tx.objectStore('sessions');
      const slot = key(snapshot.profileId, snapshot.activityId);
      const previous = checkSession(await request(table.get(slot)), snapshot.profileId, snapshot.activityId);
      if (previous.revision !== snapshot.revision || previous.id !== snapshot.id) throw new StorageConflict();
      await request(table.delete(slot));
    }),
    recoverSession: (profileId, activityId) => run(['sessions', 'recovery'], 'readwrite', async tx => {
      const table = tx.objectStore('sessions');
      const slot = key(profileId, activityId);
      const value: unknown = await request(table.get(slot));
      if (value === undefined) return;
      if (isSession(value) && value.profileId === profileId && value.activityId === activityId) throw new StorageConflict();
      await request(tx.objectStore('recovery').add({ profileId, activityId, value }, crypto.randomUUID()));
      await request(table.delete(slot));
    }),
    attempts: profileId => run(['attempts'], 'readonly', async tx => (await profileRows(tx, 'attempts', profileId, isAttempt)).items),
  };
}
