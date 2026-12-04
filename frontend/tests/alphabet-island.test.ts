import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { islandArtwork, islandAudio, islandGenerated, islandLesson, islandLocalBank, islandQA, islandQuestions,
  islandSample, islandSandboxContext, islandTemplate } from '../content/alphabet-island';
import { studentCatalog, exploreGroups } from '../domain/catalog';
import { trailTheme } from '../content/catalog';
import { approvedClip } from '../domain/audio';
import { planChallenge, reviewAssignment } from '../domain/assignments';
import { evaluate, stageTask } from '../domain/questions/evaluation';
import type { Task } from '../domain/questions/schema';

test('Alphabet Island keeps full A–Z and both audio cues independent of assignment size', () => {
  const groups = exploreGroups(islandLesson);
  const cards = groups.flatMap(group => group.items.filter(item => item.lower));
  assert.equal(cards.map(item => item.text).join(''), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  assert.equal(cards.map(item => item.lower).join(''), 'abcdefghijklmnopqrstuvwxyz');
  assert.deepEqual(cards.map(item => item.title), 'apple bear cat doll elephant fish goat hat insect jug key lion monkey nut octopus panda queen robot sun tiger umbrella van watch fox yogurt zoo'.split(' '));
  assert.equal(cards[23]?.note, 'Fox ends with X.');
  assert.equal(cards[0]?.audio?.text, 'A');
  assert.equal(cards[0]?.wordAudio?.text, 'apple');
  for (const card of cards) {
    assert.equal(card.audio?.kind, 'letter-name');
    assert.equal(card.audio?.text, card.text);
    assert.equal(card.wordAudio?.kind, 'word');
    assert.equal(card.wordAudio?.text, card.title);
  }
  assert.equal(groups[1]?.items.length, 2);
  assert.deepEqual(groups[1]?.items.map(item => [item.audio?.text, item.answerAudio?.text]), [
    ['What letter is it?', "It's letter A."],
    ['How do you spell your name?', 'C, H, E, R, R, Y.'],
  ]);
  assert.equal(islandAudio.length, 56);
  for (const clip of islandAudio) {
    assert.equal(clip.reviewStatus, 'draft');
    assert.equal(approvedClip(islandAudio, clip, 'normal'), undefined);
  }
  assert.equal(new Set(islandArtwork.map(item => item.id)).size, 27);
  for (const item of islandArtwork) assert.ok(existsSync('frontend/assets/alphabet-review/' + item.file), item.file);
});

const curriculum = (status: 'published' | 'in-review') => [{
  id: 'curriculum-fixture', title: 'Lab', courses: [{ id: 'english', slug: 'english', title: 'English', order: 1,
    units: [{ id: 'alphabet', slug: 'alphabet', title: 'Alphabet', order: 1, theme: trailTheme, lessons: [{ ...islandLesson, status }] }],
  }],
}];
test('curated coverage uses unique semantics and blocks listening pending approved media', () => {
  assert.equal(islandQuestions.length, 150);
  assert.equal(new Set(islandQuestions.map(q => q.contentKey)).size, 150);
  assert.ok(islandQuestions.every(q => q.status === 'in-review'));
  assert.equal(islandLocalBank.length, 130);
  const blocked = islandQA.filter(row => row.result.errors.length);
  assert.equal(blocked.length, 20);
  assert.ok(blocked.every(row => row.q.exerciseType === 'listen-and-choose' &&
    row.result.errors.every(issue => issue.code === 'MISSING_AUDIO')));
  assert.deepEqual(islandGenerated.map(run => run.questions.length), [26, 24, 23, 24]);
  assert.equal(new Set(islandGenerated.flatMap(run => run.questions.map(q => q.contentKey))).size, 97);
  assert.equal(new Set(islandLocalBank.flatMap(q => q.vocabularyTags.filter(tag => tag.startsWith('alphabet.')))).size, 26);
  assert.ok(islandQuestions.filter(q => q.vocabularyTags.includes('alphabet.fox')).every(q => !/fox begins|starts with x/i.test(q.prompt.instruction)));
  const spelling = islandLocalBank.find(q => q.questionId === 'island.spell-fox');
  assert.ok(spelling && spelling.task.kind === 'ordering');
  assert.equal(evaluate(spelling, spelling.task.orders[0]), 'correct');
  assert.equal(evaluate(spelling, [...spelling.task.orders[0]!].reverse()), 'incorrect');
  assert.equal(studentCatalog(curriculum('in-review')).length, 0);
});

test('default template resolves three exact seeded challenges in the sandbox only', () => {
  assert.equal(islandTemplate.status, 'in-review');
  const result = reviewAssignment(islandSample, { catalog: curriculum('published'), bank: islandSample.bank, context: islandSandboxContext });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.rows.map(row => row.requested), [10, 5, 10]);
  for (const row of islandSample.challenges) {
    const plan = (seed: string) => planChallenge(islandSample, row, islandSandboxContext, seed, 'learner-review', [], 100).entries;
    const one = plan('first');
    assert.deepEqual(one, plan('first'));
    assert.equal(one.length, row.count);
    assert.equal(new Set(one.map(item => item.question.contentKey)).size, row.count);
    assert.notDeepEqual(one.map(item => item.question.questionId), plan('new').map(item => item.question.questionId));
  }
});

const correctAnswer = (task: Task): unknown => {
  switch (task.kind) {
    case 'choice': return task.selection === 'single' ? task.correctIds[0] : task.correctIds;
    case 'text': return task.accepted[0];
    case 'pairing': return task.pairs;
    case 'ordering': return task.orders[0];
    case 'objects': return task.correctIds;
    case 'sequence': return task.steps.map(step => correctAnswer(stageTask(step)));
    default: throw new Error('Unexpected task kind in Alphabet Island: ' + task.kind);
  }
};
test('all enabled Alphabet Island exercises have a correct evaluable answer', () => {
  assert.equal(new Set(islandLocalBank.map(q => q.exerciseType)).size, 11);
  for (const question of islandLocalBank) {
    assert.equal(evaluate(question, correctAnswer(question.task)), 'correct', question.questionId);
  }
});
