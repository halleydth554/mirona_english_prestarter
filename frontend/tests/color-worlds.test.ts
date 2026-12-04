import assert from 'node:assert/strict';
import test from 'node:test';
import { butterflyGarden, colorWorlds, rainbowSafari } from '../content/color-worlds';
import { studioColors } from '../content/little-artist-studio';
import { planChallenge } from '../domain/assignments';
import { evaluate } from '../domain/questions/evaluation';
import type { HistoryEntry } from '../domain/questions/selection';
import { learningColorIds } from '../domain/questions/colors';
import { exerciseSnapshot, reduceExercise, restoreExercise, startExercise } from '../domain/questions/interaction';
import { resolveTutorial, validateTutorial } from '../domain/tutorials';
import { catalog } from '../content/catalog';
import { lessonEntries } from '../domain/catalog';
import { demoData, teacher } from '../features/management/fixtures';
import { saveAssignment } from '../services/assignment-workspace';

test('both banks validate separately from their generated pools and hide listening from the classroom preview until audio is approved', () => {
  assert.equal(studioColors.length, 5);
  assert.equal(learningColorIds.length, 11);
  for (const [world, authored, available] of [[butterflyGarden, 100, 84], [rainbowSafari, 200, 170]] as const) {
    assert.equal(world.lesson.status, 'in-review');
    assert.deepEqual(world.checked.errors, []);
    assert.equal(world.checked.questions.length, authored);
    assert.equal(new Set(world.questions.map(row => row.contentKey)).size, authored);
    assert.equal(world.labBank.length, available);
    const generated = world.generated.flatMap(row => row.questions);
    assert.ok(generated.length > learningColorIds.length);
    assert.equal(new Set(generated.map(row => row.contentKey)).size, generated.length);
    assert.ok(generated.every(row => row.origin === 'generated' && !world.questions.some(authored => authored.contentKey === row.contentKey)));
    assert.ok(world.labBank.every(row => !row.audio?.required));
    assert.ok(world.questions.filter(row => row.audio?.required).every(row => row.prompt.text === undefined && row.audio?.failure === 'skip'));
    assert.ok(world.manifest.every(row => row.reviewStatus === 'draft' && row.normalPath === null && row.slowPath === null));
  }
  assert.ok(rainbowSafari.scope.exercises.length > butterflyGarden.scope.exercises.length);
});

test('all enabled games resolve a compatible tutorial and samples stay in the tutorial lesson', () => {
  for (const world of colorWorlds) for (const row of world.checked.questions) {
    const tutorial = resolveTutorial(row.exerciseType, row.lessonId, row);
    assert.deepEqual(validateTutorial(tutorial, row.exerciseType).errors, [], row.questionId);
    if (tutorial.sample) {
      assert.equal(tutorial.sample.lessonId, 'tutorial');
      assert.ok(!world.sample.bank.some(q => q.questionId === tutorial.sample?.questionId));
    }
  }
});

const mixed = (count: number, seed = 'review', history: HistoryEntry[] = []) =>
  planChallenge(rainbowSafari.sample, { id: 'mixed', exercise: 'mixed-review', count },
    rainbowSafari.localContext, seed, 'reviewer', history, 10, 'lab');

test('Mixed Review preserves requested size, seed, uniqueness, diversity and required coverage before adaptive quotas', () => {
  for (const size of [5, 10, 15, 20, 30]) {
    const first = mixed(size), repeat = mixed(size);
    assert.equal(first.entries.length, size);
    assert.equal(new Set(first.entries.map(row => row.question.contentKey)).size, size);
    assert.equal(first.coverage.covered.length + first.coverage.uncovered.length, first.coverage.required.length);
    assert.deepEqual(first.entries.map(row => row.question.questionId), repeat.entries.map(row => row.question.questionId));
    assert.ok(first.coverage.exercises.length > 1);
    assert.ok(first.entries.every(row => row.question.classification !== 'extension'));
    if (size >= 20) assert.deepEqual(first.coverage.uncovered, []);
  }
  const history = mixed(30).entries.map((entry, i): HistoryEntry => ({
    profileId: 'reviewer', sessionId: 'last-safari', contentKey: entry.question.contentKey, occurredAt: i % 3,
    firstAttemptCorrect: i % 3 === 0,
  }));
  const retake = mixed(20, 'another-seed', history);
  assert.deepEqual(retake.coverage.uncovered, []);
  assert.notDeepEqual(retake.entries.map(row => row.question.questionId), mixed(20).entries.map(row => row.question.questionId));
});

test('Mixed Review exposes a restricted pool and rejects lessons without a coverage policy', () => {
  const first = rainbowSafari.sample.bank.find(row => row.exerciseType === 'look-and-choose' && row.classification !== 'extension')!;
  const planned = planChallenge({ ...rainbowSafari.sample, bank: [first, first] }, { id: 'mixed', exercise: 'mixed-review', count: 5 },
    rainbowSafari.localContext, 'test', 'reviewer', [], 0, 'lab');
  assert.equal(planned.reason, 'pool-exhausted');
  assert.equal(planned.entries.length, 1);
  assert.ok(planned.coverage.unavailable.includes('skill:listening'));
  assert.equal(planChallenge(butterflyGarden.sample, { id: 'mixed', exercise: 'mixed-review', count: 5 },
    butterflyGarden.localContext, 'test', 'reviewer', [], 0, 'lab').available, 0);
});

test('publishing a Mixed Review in the local workspace pins the same eligible pool used by Builder', () => {
  const world = rainbowSafari;
  const location = lessonEntries(catalog)[0]!;
  const environment = { context: world.labContext, bank: world.labBank, catalog: [{
    ...location.curriculum, id: world.labScope.curriculumId, courses: [{ ...location.course,
      units: [{ ...location.unit, lessons: [{ ...world.lesson, status: 'published' as const }] }],
    }],
  }] };
  const challenge = { id: 'mixed', exercise: 'mixed-review', count: 20 } as const;
  const workspace = { assignments: [], questions: [], templates: [], audit: [] };
  const saved = saveAssignment(workspace, teacher, demoData, environment, { classId: 'class-01', scope: world.template.scope,
    title: 'Safari integration check', challenges: [challenge], completion: 'flexible', allowRetakes: true,
  }, 10, 'publish').value;
  assert.ok(saved.bank.length > challenge.count);
  assert.ok(saved.bank.every(row => row.classification !== 'extension'));
  const plan = planChallenge(saved, challenge, world.labContext, 'stable', 'learner-01', [], 10);
  assert.equal(plan.entries.length, challenge.count);
  assert.deepEqual(plan.coverage.unavailable, ['skill:listening']);
  assert.deepEqual(plan.coverage.uncovered, ['skill:listening']);
});

test('two-color grammar accepts both orders, and repeat letters retain their own token IDs', () => {
  const dual = rainbowSafari.questions.find(q => q.exerciseType === 'sentence-builder' && q.grammarTags.includes('two-colors'));
  assert.ok(dual?.task.kind === 'ordering');
  assert.equal(dual.task.orders.length, 2);
  for (const order of dual.task.orders) assert.equal(evaluate(dual, order), 'correct');
  const spelling = rainbowSafari.questions.find(q => q.exerciseType === 'unscramble-words' && q.vocabularyTags[0] === 'color.yellow');
  assert.ok(spelling?.task.kind === 'ordering');
  assert.equal(spelling.task.tokens.filter(row => row.label === 'l').length, 2);
  assert.equal(new Set(spelling.task.orders[0]).size, 'yellow'.length);
});

test('Safari treasure hunt groups five different stations into one question and restores its interaction snapshot', () => {
  const q = rainbowSafari.questions.find(q => q.exerciseType === 'treasure-hunt')!;
  assert.equal(q.task.steps.length, 5);
  assert.equal(new Set(q.task.steps.map(step => step.challenge?.kind ?? 'choice')).size, 5);
  const initial = reduceExercise(q, startExercise(q, 'safari-run'), { type: 'init' });
  const started = reduceExercise(q, initial, { type: 'choose', id: 'word-0' });
  const snapshot = exerciseSnapshot(started);
  const restored = restoreExercise(q, snapshot);
  assert.ok(restored);
  assert.equal(restored.stage, started.stage);
  assert.deepEqual(restored.draft.selected, ['word-0']);
});

test('repainting, clearing and undoing a Safari picture survive resume without recording a scored attempt', () => {
  const q = rainbowSafari.questions.find(q => q.exerciseType === 'coloring-game')!;
  const region = q.task.targetIds[0]!;
  let state = reduceExercise(q, startExercise(q, 'safari-paint'), { type: 'init' });
  for (const color of ['red', 'blue']) {
    state = reduceExercise(q, state, { type: 'pick', id: color });
    state = reduceExercise(q, state, { type: 'place', id: region });
  }
  state = reduceExercise(q, state, { type: 'clear-paint' });
  const loaded = restoreExercise(q, exerciseSnapshot(state));
  assert.ok(loaded);
  state = reduceExercise(q, loaded, { type: 'undo-paint' });
  assert.equal(state.draft.mapping[region], 'blue');
  state = reduceExercise(q, state, { type: 'undo-paint' });
  assert.equal(state.draft.mapping[region], 'red');
  assert.deepEqual(state.events, []);
});
