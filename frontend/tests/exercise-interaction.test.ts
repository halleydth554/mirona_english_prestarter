import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exerciseSnapshot, reduceExercise, restoreExercise, startExercise } from '../domain/questions/interaction';
import type { Action, ExerciseState } from '../domain/questions/interaction';
import { stageTask, stageVisual } from '../domain/questions/evaluation';
import { exerciseTypes } from '../domain/questions/schema';
import type { ExerciseType, Question, Task } from '../domain/questions/schema';
import { validateQuestion } from '../domain/questions/validation';
import { exerciseFixtureContext, exerciseFixtures } from '../features/exercise-playground/fixtures';
import { answerActions } from './exercise-cases';

const question = <K extends ExerciseType>(type: K) => exerciseFixtures.find(item => item.exerciseType === type)! as Question<K>;
const drive = (q: Question, state: ExerciseState, ...actions: Action[]) =>
  actions.reduce((current, action) => reduceExercise(q, current, action), state);
const ready = (q: Question) => drive(q, startExercise(q, 'run-test'), { type: 'init' });
const attempts = (state: ExerciseState) => state.events.filter(event => event.type === 'attempt');
const submit = { type: 'submit' } as const;
const resolve = { type: 'resolve' } as const;

test('two valid fixtures for each registry type', () => {
  assert.equal(exerciseFixtures.length, 46);
  for (const type of exerciseTypes) {
    const variants = exerciseFixtures.filter(q => q.exerciseType === type);
    assert.equal(variants.length, 2, type);
    for (const q of variants) assert.deepEqual(validateQuestion(q, exerciseFixtureContext).errors, [], q.questionId);
  }
});

for (const type of exerciseTypes) {
  if (type === 'memory-cards' || type === 'treasure-hunt') continue;
  test(type + ': correct, incorrect, stopped submit, completion, reset and data-driven assessment', () => {
    const q = question(type);
    let state = ready(q);
    if (q.audio) state = drive(q, state, { type: 'audio', value: 'played' });
    const wrong = drive(q, state, ...answerActions(q.task, q.visual, true), submit, submit, resolve, resolve);
    assert.equal(wrong.phase, 'retry', q.questionId);
    assert.deepEqual(attempts(wrong).map(event => [event.unit, event.result, event.firstAttempt]), [['question', 'incorrect', true]]);
    const correct = drive(q, state, ...answerActions(q.task, q.visual), submit, resolve, resolve);
    assert.equal(correct.phase, 'completed', q.questionId);
    assert.deepEqual(correct.events.map(event => event.type), [...(q.audio ? ['audio-played'] : []), 'attempt', 'completed']);
    const reset = drive(q, correct, { type: 'reset' });
    assert.equal(reset.phase, 'ready');
    assert.equal(reset.events.at(-1)?.sequence, correct.sequence + 1);
    assert.deepEqual(reset.draft.selected, []);
  });
}

test('memory locks the third flip and emits one failed pair followed by a distinct retry', () => {
  const q = question('memory-cards');
  const pairs = Object.entries(q.task.pairs);
  const flip = (side: 'left' | 'right', id: string): Action => ({ type: 'flip', card: { side, id } });
  let state = drive(q, ready(q), flip('left', pairs[0]![0]), flip('right', pairs[1]![1]), flip('left', pairs[1]![0]));
  assert.equal(state.phase, 'retry');
  assert.equal(attempts(state).length, 1);
  state = drive(q, state, { type: 'resolve-memory' });
  for (const [left, right] of pairs) state = drive(q, state, flip('left', left), flip('right', right), { type: 'resolve-memory' });
  assert.equal(state.phase, 'completed');
  assert.equal(attempts(state)[1]?.firstAttempt, false);
  assert.equal(attempts(state)[1]?.unit, 'pair');
});

test('treasure stages retry in place, resume at the saved clue and reward only the last clue', () => {
  const q = question('treasure-hunt');
  const step = q.task.steps[0]!;
  const firstTask: Task = stageTask(step);
  let state = drive(q, ready(q), ...answerActions(firstTask, stageVisual(step), true), submit, resolve);
  assert.equal(state.phase, 'retry');
  state = drive(q, state, { type: 'retry' }, ...answerActions(firstTask, stageVisual(step)), submit, resolve);
  assert.equal(state.phase, 'correct');
  assert.deepEqual(attempts(state).map(event => event.firstAttempt), [true, false]);
  const saved = exerciseSnapshot(state);
  const restored = restoreExercise(q, JSON.parse(JSON.stringify(saved)));
  assert.ok(restored);
  assert.equal(restoreExercise(q, { ...saved, stage: 99 }), undefined);
  assert.equal(restoreExercise(q, { ...saved, draft: { ...saved.draft, selected: ['unknown-object'] } }), undefined);
  assert.equal(restoreExercise({ ...q, questionVersion: q.questionVersion + 1 }, saved), undefined);
  const next = q.task.steps[1]!;
  state = drive(q, restored, { type: 'next-stage' }, ...answerActions(stageTask(next), stageVisual(next)), submit, resolve);
  assert.equal(state.phase, 'completed');
  assert.equal(attempts(state)[0]?.unitId, next.id);
});

test('token movement and replacement preserve distinct repeated letters and ignore repeated ID', () => {
  const q = question('missing-letters');
  const [first, second] = q.task.letters!;
  const state = drive(q, ready(q), { type: 'token-add', id: first!.id }, { type: 'token-add', id: first!.id },
    { type: 'token-add', id: second!.id }, { type: 'token-move', id: second!.id, direction: -1 });
  assert.deepEqual(state.draft.tokens, [second!.id, first!.id]);
  const edited = drive(q, state, { type: 'token-remove', id: first!.id }, { type: 'token-add', id: first!.id }, submit, resolve);
  assert.equal(edited.phase, 'completed');
});

test('missing media is unscored, audio gates answers and pause requires replay', () => {
  const q = question('listen-and-choose');
  const state = ready(q);
  const gated = drive(q, state, ...answerActions(q.task, q.visual), submit, resolve);
  assert.equal(gated, state);
  const interrupted = drive(q, state, { type: 'audio', value: 'unavailable' }, { type: 'skip' });
  assert.deepEqual(interrupted.events.map(event => event.type), ['technical', 'skipped']);
  const paused = drive(q, state, { type: 'audio', value: 'played' }, { type: 'pause' }, { type: 'resume' });
  assert.equal(paused.audio, 'not-played');
  assert.deepEqual(paused.events.map(event => event.type), ['audio-played', 'paused', 'resumed']);
});
