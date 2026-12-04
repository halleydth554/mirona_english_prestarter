import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { publishedCollections, publishedPractice } from '../content/practice';
import { officialAssessment } from '../domain/official-assessment';
import { filterReportingPeriod, historyFor, lessonProgress, mastery, measure, mistakes, rewards, teacherRow } from '../domain/practice-progress';
import { openSession, pinSessionContext, planSession, restoreSession, runKey, transition, validSettings } from '../domain/session';
import type { Session, SessionCommand, SessionHeader } from '../domain/session';
import { exerciseSnapshot, reduceExercise, startExercise } from '../domain/questions/interaction';
import type { Action } from '../domain/questions/interaction';
import { assessmentView, stageTask, stageVisual } from '../domain/questions/evaluation';
import type { Question } from '../domain/questions/schema';
import { contractScope } from '../features/question-lab/fixtures';
import { exerciseFixtures } from '../features/exercise-playground/fixtures';
import { answerActions } from './exercise-cases';
import { practiceStorage } from '../services/practice-storage';

const scope = publishedPractice.context.lessons[0]!;
const now = 1800000000000;
const header = (questions = publishedPractice.bank, base = scope): SessionHeader => ({
  schema: 1, id: 'session-1', profileId: 'profile-1', curriculumId: base.curriculumId, lessonId: base.lessonId,
  lessonVersionId: base.lessonVersionId, settings: { mode: 'quick', difficulty: 'mixed' }, seed: 'test',
  requested: 10, createdAt: now, source: 'local-practice', policy: 'practice-v1', questions,
});
const initialize = [{ type: 'prepare', at: now }, { type: 'start', at: now }] as const;
function apply(session: Session, ...commands: SessionCommand[]) {
  return commands.reduce((previous, command) => {
    const result = transition(previous, command);
    assert.ok(result, command.type);
    return result;
  }, session);
}
const start = (head = header()) => apply(openSession(head), ...initialize);
function play(session: Session, actions: readonly Action[]) {
  const q = session.header.questions[session.index]!;
  const state = actions.reduce((state, action) => reduceExercise(q, state, action),
    reduceExercise(q, startExercise(q, runKey(session.header, session.index)), { type: 'init' }));
  const commands = [
    ...(state.events.some(event => event.type === 'attempt') ? [{ type: 'submit', at: now } as const] : []),
    { type: 'update', index: session.index, events: state.events, snapshot: exerciseSnapshot(state), at: now } as const,
  ];
  return { state: apply(session, ...commands), commands };
}
const submit = [{ type: 'submit' }, { type: 'resolve' }] as const;
const solve = (q: Question): Action[] => [...answerActions(q.task, q.visual), ...submit];

test('all configured modes, scoped reproducibility, finite pool and clean cold start', () => {
  const { bank, context } = publishedPractice;
  const create = (mode: SessionHeader['settings']['mode'], seed = 'a', difficulty: SessionHeader['settings']['difficulty'] = 'mixed') =>
    planSession(bank, context, { ...scope, settings: { mode, difficulty, skill: mode === 'skill' ? scope.skills[0] : undefined,
      exercise: mode === 'exercise' ? 'matching-pairs' : undefined }, seed, profileId: 'profile-1', now, history: [], source: 'published' });
  assert.equal(validSettings({ mode: 'skill', difficulty: 'mixed' }), false);
  for (const [mode, size] of [['quick', 10], ['daily', 20], ['super', 30], ['endless', 100], ['skill', 10], ['exercise', 10]] as const) {
    const selected = create(mode);
    assert.equal(selected.requested, size);
    assert.equal(selected.exhausted, true);
    assert.deepEqual(selected.entries, create(mode).entries);
    assert.equal(new Set(selected.entries.map(row => row.question.contentKey)).size, selected.entries.length);
  }
  assert.equal(create('quick', 'a', 'hard').entries.length, 0);
  assert.equal(create('mistakes').entries.length, 0);
  assert.equal(create('exercise').entries[0]?.question.exerciseType, 'matching-pairs');
});

test('transition rejects forged grade, wrong order, replay and incompatible recovery', () => {
  const q = publishedPractice.bank[0]!;
  const base = start(header([q]));
  assert.equal(transition(base, { type: 'next', at: now }), undefined);
  const { state, commands } = play(base, solve(q));
  assert.equal(state.status, 'feedback');
  const [begin, input] = commands;
  assert.ok(begin?.type === 'submit' && input?.type === 'update');
  const submitting = apply(base, begin);
  const forged = { ...input, events: input.events.map(event => event.type === 'attempt' ? { ...event, result: 'incorrect' as const } : event) };
  assert.equal(transition(submitting, forged), undefined);
  assert.equal(transition(state, input), undefined);
  const done = { type: 'next', at: now } as const;
  assert.equal(apply(state, done).status, 'completed');
  const journal = [...initialize, ...commands, done];
  const stored = JSON.parse(JSON.stringify({ header: base.header, revision: 3, journal }));
  assert.equal(restoreSession(stored, 'profile-1', publishedPractice.context, 'published')?.session.status, 'completed');
  assert.equal(restoreSession(stored, 'profile-2', publishedPractice.context, 'published'), undefined);
  assert.equal(restoreSession({ ...stored, journal: [...journal, done] }, 'profile-1', publishedPractice.context, 'published'), undefined);
  assert.equal(restoreSession(stored, 'profile-1', { ...publishedPractice.context, lessons: [] }, 'published'), undefined);
  const upgraded = { ...publishedPractice.context, lessons: [{ ...scope, lessonVersionId: scope.lessonId + '.v2' }] };
  const pinned = { ...stored, header: { ...stored.header, pinnedContext: pinSessionContext(base.header, publishedPractice.context) } };
  assert.equal(restoreSession(pinned, 'profile-1', upgraded, 'published')?.session.status, 'completed');
  assert.equal(restoreSession({ ...pinned, journal: initialize }, 'profile-1', upgraded, 'published'), undefined);
});

test('assisted retry retains first-attempt results, distinct progress and timed interactions', () => {
  const q = publishedPractice.bank.find(item => item.exerciseType === 'matching-pairs')!;
  let session = start(header([q]));
  session = apply(session, { type: 'time', at: now, index: 0, ms: 8000 }, { type: 'pause', at: now });
  assert.equal(transition(session, { type: 'time', at: now, index: 0, ms: 8000 }), undefined);
  session = apply(session, { type: 'resume', at: now });
  const { state } = play(session, [{ type: 'hint' }, ...answerActions(q.task, q.visual, true),
    ...submit, { type: 'retry' }, ...solve(q)]);
  const stats = measure(state);
  assert.equal(stats.activeMs, 8000);
  assert.equal(stats.firstAccuracy, 0);
  assert.equal(stats.unassistedAccuracy, null);
  assert.equal(stats.retries, 1);
  assert.equal(stats.eventualCorrectness, 1);
  assert.equal(mistakes([state], 'profile-1', scope.curriculumId).length, 1);
  assert.equal(mistakes([state], 'profile-2', scope.curriculumId).length, 0);
  assert.equal(lessonProgress([state], publishedPractice.bank, scope.lessonVersionId).covered, 1);
});

test('treasure and memory produce independent per-stage or pair results', () => {
  const q = exerciseFixtures.find(item => item.exerciseType === 'treasure-hunt')!;
  assert.equal(q.task.kind, 'sequence');
  if (q.task.kind !== 'sequence') return;
  const stageOne = q.task.steps[0]!, stageTwo = q.task.steps[1]!;
  const firstClue = [...answerActions(stageTask(stageOne), stageVisual(stageOne)), ...submit];
  const base = start(header([q], contractScope));
  const partial = play(base, firstClue).state;
  assert.equal(historyFor([partial], 'profile-1', contractScope.curriculumId)[0]?.firstAttemptCorrect, null);
  const actions: Action[] = [...firstClue, { type: 'next-stage' }, ...answerActions(stageTask(stageTwo), stageVisual(stageTwo)), ...submit];
  assert.equal(measure(play(base, actions).state).byUnit.find(row => row.unit === 'stage')?.eligible, 2);
  const memory = exerciseFixtures.find(item => item.exerciseType === 'memory-cards')!;
  if (memory.task.kind !== 'pairing') assert.fail();
  const cards: Action[] = Object.entries(memory.task.pairs).flatMap(([left, right]) =>
    [{ type: 'flip', card: { side: 'left', id: left } }, { type: 'flip', card: { side: 'right', id: right } }, { type: 'resolve-memory' }]);
  const paired = play(start(header([memory], contractScope)), cards).state;
  assert.equal(paired.status, 'feedback');
  assert.equal(measure(paired).byUnit.find(row => row.unit === 'pair')?.eligible, memory.task.left.length);
});

test('technical skips exclude an unattempted question and never grant rewards', () => {
  const q = exerciseFixtures.find(item => item.exerciseType === 'listen-and-choose')!;
  const skipped = play(start(header([q], contractScope)), [{ type: 'audio', value: 'unavailable' }, { type: 'skip' }]).state;
  const complete = apply(skipped, { type: 'next', at: now });
  const metrics = measure(complete);
  assert.equal(metrics.technical, 1);
  assert.equal(metrics.skipped, 1);
  assert.equal(metrics.incorrect, 0);
  assert.equal(metrics.completionRate, null);
  assert.deepEqual(rewards([complete], {}), []);
});

test('a required listening answer needs an audio playback event in the journal', () => {
  const q = exerciseFixtures.find(item => item.exerciseType === 'listen-and-choose')!;
  const base = start(header([q], contractScope));
  const { state, commands } = play(base, [{ type: 'audio', value: 'played' }, ...solve(q)]);
  assert.equal(state.status, 'feedback');
  const update = commands.find(command => command.type === 'update')!;
  const fabricated = update.events.filter(event => event.type !== 'audio-played').map(event => ({ ...event, sequence: event.sequence - 1 }));
  const pending = apply(base, { type: 'submit', at: now });
  assert.equal(transition(pending, { ...update, events: fabricated, snapshot: { ...update.snapshot, sequence: 2 } }), undefined);
});

test('mastery needs repeated distinct observations and rewards are stable across replay', () => {
  const bank = publishedPractice.bank.filter(q => q.exerciseType === 'look-and-choose');
  const completed = Array.from({ length: 5 }, (_, i) => {
    const q = bank[i % bank.length]!;
    const head = { ...header([q]), id: 'trail-' + i };
    return apply(play(start(head), solve(q)).state, { type: 'next', at: now });
  });
  const tag = 'skill:' + scope.skills[0];
  assert.equal(mastery(completed.slice(0, 1), 'profile-1', scope.curriculumId, bank, now).find(row => row.tag === tag)?.level, 'Learning');
  assert.equal(mastery(completed, 'profile-1', scope.curriculumId, bank, now).find(row => row.tag === tag)?.level, 'Mastered');
  assert.equal(mastery(completed, 'profile-1', scope.curriculumId, bank, now + 22 * 86_400_000).find(row => row.tag === tag)?.level, 'Needs review');
  assert.deepEqual(rewards(completed, publishedCollections), rewards([...completed, ...completed], publishedCollections));
  assert.equal(rewards(completed, publishedCollections).filter(row => row.type === 'collectible').length, 5);
  const report = teacherRow(completed[0]!)!;
  assert.equal(report.source, 'local-practice');
  assert.equal(filterReportingPeriod([report], { curriculumId: scope.curriculumId, source: 'server-verified' }).length, 0);
  assert.equal(officialAssessment.status, 'disabled');
  const dto = assessmentView(bank[0], publishedPractice.context);
  assert.ok(dto && !JSON.stringify(dto).includes('correctIds'));
});

test('IndexedDB commits rewards with completion, deduplicates Daily and quarantines corrupt rows', async () => {
  const factory = new IDBFactory();
  Object.defineProperty(globalThis, 'indexedDB', { value: factory, configurable: true });
  const repo = practiceStorage(publishedPractice.context, 'published', publishedCollections);
  const q = publishedPractice.bank[0]!;
  const daily = { ...header([q]), settings: { mode: 'daily', difficulty: 'easy' } } as const;
  const [left, right] = await Promise.all([repo.create(daily), repo.create({ ...daily, id: 'another-tab' })]);
  assert.equal(left.record.header.id, right.record.header.id);
  const batch = play(left.session, solve(q)).commands;
  const next = await repo.append(left, batch);
  const race = await Promise.allSettled([
    repo.append(next, [{ type: 'next', at: now }]),
    repo.append(next, [{ type: 'next', at: now }]),
  ]);
  assert.equal(race.filter(result => result.status === 'fulfilled').length, 1);
  const persisted = await repo.list('profile-1');
  assert.equal(persisted.earned.filter(event => event.type === 'collectible').length, 1);
  assert.equal(persisted.items[0]?.session.status, 'completed');
  assert.equal((await repo.list('profile-2')).earned.length, 0);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = factory.open('mirona-v2-practice', 2);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('practice-sessions', 'readwrite');
    tx.objectStore('practice-sessions').put({ ...left.record, header: { ...left.record.header, id: 'broken', schema: 99 } });
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
  db.close();
  assert.deepEqual((await repo.list('profile-1')).unavailable, ['broken']);
  await repo.quarantine('profile-1', 'broken');
  assert.equal((await repo.list('profile-1')).unavailable.length, 0);
  assert.equal((await repo.list('profile-1')).earned.filter(event => event.type === 'collectible').length, 1);
});
