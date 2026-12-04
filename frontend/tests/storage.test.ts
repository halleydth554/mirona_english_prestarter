import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { answerQuestion, completedRounds, firstCorrect } from '../domain/learning';
import type { SessionSnapshot } from '../domain/learning';
import { InvalidSnapshot, openLearningStorage, StorageConflict } from '../services/storage';

const activityId = 'sample-activity';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const time = '2026-01-01T00:00:00.000Z';
const questions = [{ id: 'q1', prompt: 'Apple', options: ['A', 'B'], answer: 'A' }];

function fresh(profileId: string): SessionSnapshot {
  return { schema: 1, id: crypto.randomUUID(), profileId, lessonId: 'demo-lesson', lessonVersion: 1,
    activityId, activitySize: questions.length, revision: 0, rounds: [], updatedAt: time };
}
function inject(factory: IDBFactory, name: string, table: string, key: IDBValidKey, value: unknown) {
  return new Promise<void>((resolve, reject) => {
    const open = factory.open(name);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).put(value, key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

describe('IndexedDB', () => {
  it('keeps profile preferences, session, score and attempts isolated and resumes on another connection', async () => {
    const db = new IDBFactory();
    const storage = await openLearningStorage(db);
    const one = await storage.createProfile('  Pilot One  ');
    const two = await storage.createProfile('Pilot Two');
    assert.notEqual(one.id, two.id);
    const rates = { normal: 0.95, slow: 0.7 };
    await storage.updateProfile(one, { displayName: 'Trail One', preferences: { speed: 'slow', effects: false, speechRates: rates } });
    const partial = await storage.saveSession(answerQuestion(fresh(one.id), questions, 'B', time));
    assert.equal(completedRounds(partial), 0);
    const restored = await openLearningStorage(db);
    assert.deepEqual(await restored.session(one.id, activityId), partial);
    assert.equal(await restored.session(two.id, activityId), undefined);
    await restored.saveSession(answerQuestion(partial, questions, 'A', time));
    const [attempt] = await storage.attempts(one.id);
    assert.equal(attempt?.firstCorrect, 0);
    assert.equal(attempt?.rounds[0]?.answers.length, 2);
    assert.equal((await storage.overview(one.id)).progress.length, 1);
    assert.equal((await storage.overview(two.id)).progress.length, 0);
    assert.deepEqual(await storage.attempts(two.id), []);
    const { items } = await restored.profiles();
    assert.deepEqual(items.find(item => item.id === one.id)?.preferences, { speed: 'slow', effects: false, speechRates: rates });
    assert.deepEqual(items.find(item => item.id === two.id)?.preferences, { speed: 'normal', effects: true });
  });

  it('rejects stale tab writes and keeps a single committed completion', async () => {
    const factory = new IDBFactory();
    const one = await openLearningStorage(factory);
    const two = await openLearningStorage(factory);
    const profile = await one.createProfile('Two tabs');
    const original = fresh(profile.id);
    const partial = await one.saveSession(answerQuestion(original, questions, 'B', time));
    await assert.rejects(two.saveSession(answerQuestion(original, questions, 'A', time)), StorageConflict);
    const final = await two.saveSession(answerQuestion(partial, questions, 'A', time));
    assert.equal(firstCorrect(final.rounds), 0);
    await assert.rejects(one.saveSession(final), StorageConflict);
    await assert.rejects(one.restartSession(partial), StorageConflict);
    await one.restartSession(final);
    assert.equal(await two.session(profile.id, activityId), undefined);
    assert.equal((await two.attempts(profile.id)).length, 1);
  });

  it('detects a damaged snapshot and explicitly quarantines only that slot', async () => {
    const database = new IDBFactory();
    const storage = await openLearningStorage(database, 'recover');
    const learner = await storage.createProfile('Recovery check');
    const another = await storage.createProfile('Other profile');
    const good = await storage.saveSession(answerQuestion(fresh(another.id), questions, 'B', time));
    await inject(database, 'recover', 'sessions', JSON.stringify([learner.id, activityId]), { schema: 99, profileId: learner.id });
    await assert.rejects(storage.session(learner.id, activityId), InvalidSnapshot);
    assert.equal((await storage.overview(learner.id)).skipped, 1);
    await storage.recoverSession(learner.id, activityId);
    assert.equal(await storage.session(learner.id, activityId), undefined);
    assert.deepEqual(await storage.session(another.id, activityId), good);
    await assert.rejects(storage.recoverSession(another.id, activityId), StorageConflict);
  });
});
