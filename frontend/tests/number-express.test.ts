import assert from 'node:assert/strict';
import { test } from 'node:test';
import { islandQuestions, islandSandboxBank } from '../content/alphabet-island';
import { cargo, numberAdditions, numberAudioManifest, numberCards, numberGenerated, numberLesson, numberPatterns,
  numberQA, numberQuestions, numberSample, numberSandboxContext, numberTemplate } from '../content/number-express';
import { planChallenge } from '../domain/assignments';
import { startExercise } from '../domain/questions/interaction';
import { exerciseTypes } from '../domain/questions/schema';
import { validateBank } from '../domain/questions/validation';
import { resolveTutorial, validateTutorial } from '../domain/tutorials';

test('Number Express maps all 20 numbers to curriculum, playback and exact cargo', () => {
  assert.deepEqual(numberCards.map(card => card.word), [
    'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
    'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
  ]);
  assert.equal(numberLesson.status, 'in-review');
  assert.deepEqual(numberPatterns.map(row => row.question.text), ['What number is it?', 'How old are you?']);
  for (const [i, card] of numberCards.entries()) {
    assert.equal(card.n, i + 1);
    assert.equal(card.classification, i < 10 ? 'review' : 'core');
    assert.equal(card.audio.text, card.word);
    assert.deepEqual(card.source.slides, [3]);
    assert.equal(cargo([card.n]).items.length, card.n);
    assert.equal(numberAudioManifest.find(row => row.id === card.audio.id)?.normalPath, null);
  }
  for (const [a, b] of numberAdditions) {
    const scene = cargo([a, b]);
    assert.equal(scene.items.length, a + b);
    assert.deepEqual(scene.groups?.map(row => row.itemIds.length), [a, b]);
    assert.equal(new Set(scene.items.map(row => row.id)).size, a + b);
  }
});

test('Number Express draft 150 includes 30 audio-gated questions and no duplicates or curriculum errors', () => {
  assert.equal(numberQuestions.length, 150);
  assert.equal(new Set(numberQuestions.map(q => q.contentKey)).size, 150);
  assert.equal(numberQA.questions.length, 120);
  assert.equal(numberQA.errors.length, 30);
  assert.ok(numberQA.errors.every(row => row.code === 'MISSING_AUDIO'));
  assert.deepEqual(validateBank(numberSample.bank, numberSandboxContext).errors, []);
  assert.equal(new Set(numberSample.bank.map(q => q.exerciseType)).size, 10);
  for (const card of numberCards) {
    assert.ok(new Set(numberSample.bank.filter(q => q.vocabularyTags.includes(card.id)).map(q => q.exerciseType)).size >= 2, card.id);
  }
  for (const q of numberQuestions) {
    if (q.task.kind === 'counting') assert.equal(q.visual.kind === 'scene' && q.visual.items.length, q.task.total);
    if (q.audio?.required) {
      assert.equal(q.prompt.text, undefined);
      assert.equal(q.audio.failure, 'skip');
    }
  }
});

test('Number Express uses bounded valid generators and seeded selection inside the teacher challenge', () => {
  assert.ok(numberGenerated.length >= 50);
  assert.equal(new Set(numberGenerated.map(q => q.contentKey)).size, numberGenerated.length);
  assert.ok(validateBank(numberGenerated, numberSandboxContext).errors.length === 0);
  for (const challenge of numberTemplate.challenges) {
    const plan = (seed: string) => planChallenge(numberSample, challenge, numberSandboxContext, seed, 'local-profile', [], 1)
      .entries.map(entry => entry.question);
    const first = plan('phase-five-a');
    assert.equal(first.length, challenge.count);
    assert.ok(first.every(q => q.exerciseType === challenge.exercise && q.lessonVersionId === 'number-express.v1'));
    assert.deepEqual(first, plan('phase-five-a'));
    assert.notDeepEqual(first, plan('phase-five-b'));
  }
});

test('Tutorial resolution covers registry defaults and both reviewed lessons, including variants and isolated samples', () => {
  for (const exercise of exerciseTypes) assert.deepEqual(validateTutorial(resolveTutorial(exercise), exercise).errors, []);
  for (const [concept, bank] of [['alphabet-island', islandQuestions], ['number-express', numberQuestions]] as const) {
    for (const q of bank) {
      const tutorial = resolveTutorial(q.exerciseType, concept, q);
      assert.deepEqual(validateTutorial(tutorial, q.exerciseType).errors, []);
      assert.ok(validateTutorial(tutorial, q.exerciseType, true).errors.includes('Teacher review pending'));
      if (tutorial.sample) {
        assert.equal(startExercise(tutorial.sample, 'unscored').runId, 'unscored');
        assert.ok(![...numberQuestions, ...islandQuestions].some(row => row.questionId === tutorial.sample!.questionId));
      }
    }
  }
  assert.equal(resolveTutorial('number-ordering', 'number-express').title, 'Train Builder');
  const find = islandSandboxBank.filter(row => row.exerciseType === 'read-and-find');
  assert.deepEqual(new Set(find.map(row => resolveTutorial(row.exerciseType, 'alphabet-island', row).variant)),
    new Set(['letter-case', 'picture-word']));
  const addition = numberQuestions.find(row => row.primarySkill === 'addition')!;
  assert.equal(resolveTutorial(addition.exerciseType, 'number-express', addition).title, 'Addition Train');
});
