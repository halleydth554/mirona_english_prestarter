import assert from 'node:assert/strict';
import { it } from 'node:test';
import { assessmentSubmission, assessmentView, evaluate, summarizeEvaluation } from '../domain/questions/evaluation';
import { generateQuestions, generatorRegistry } from '../domain/questions/generation';
import type { GeneratorId } from '../domain/questions/generation';
import { contentKey } from '../domain/questions/keys';
import { exerciseRegistry, exerciseTypes } from '../domain/questions/schema';
import type { ExerciseType, Question } from '../domain/questions/schema';
import { allocateQuotas, choicePresentation, interactionPresentation, selectQuestions } from '../domain/questions/selection';
import type { HistoryEntry, SelectionOptions } from '../domain/questions/selection';
import { curatedBank, validateBank, validateQuestion } from '../domain/questions/validation';
import { curatedFixtures, contractScope, fixtureContext, lessonFixtures } from '../features/question-lab/fixtures';

const plans = lessonFixtures.flatMap(lesson => lesson.inputs);
const plan = (name: GeneratorId) => plans.find(item => item.generator === name)!;
const fixture = <E extends ExerciseType>(exercise: E) =>
  curatedFixtures.find((question): question is Question<E> => question.exerciseType === exercise)!;
const rekey = <Q extends Question>(question: Q): Q => ({ ...question, contentKey: contentKey(question) });
const options: SelectionOptions = { mode: { mode: 'quick' }, source: 'lab', seed: 'test', profileId: 'profile-a', now: 200, history: [] };
const codes = (question: unknown) => validateQuestion(question, fixtureContext).errors.map(issue => issue.code);

function solution(q: Question): unknown {
  const { task } = q;
  switch (task.kind) {
    case 'choice': return task.selection === 'single' ? task.correctIds[0] : task.correctIds;
    case 'text': return task.accepted[0];
    case 'pairing': return task.pairs;
    case 'ordering': return task.orders[0];
    case 'sorting': return task.destinations;
    case 'counting': return task.total;
    case 'coloring': return task.colors;
    case 'objects': return task.correctIds;
    case 'placement': return Object.fromEntries(task.slots.map((slot, index) => [slot.id, task.pieces[index]!.id]));
    case 'sequence': return task.steps.map(step => step.correctIds);
  }
}

it('validates and evaluates a synthetic fixture for each of the 23 registered exercises', () => {
  const result = curatedBank(curatedFixtures, fixtureContext);
  assert.deepEqual(result.errors, []);
  assert.equal(result.questions.length, 23);
  assert.deepEqual(new Set(result.questions.map(item => item.exerciseType)), new Set(exerciseTypes));
  assert.equal(result.byLesson.get(contractScope.lessonId)?.get(contractScope.lessonVersionId)?.length, 23);
  for (const question of result.questions) {
    assert.equal(question.task.kind, exerciseRegistry[question.exerciseType]);
    assert.equal(evaluate(question, solution(question), 'played'), 'correct', question.exerciseType);
    assert.equal(evaluate(question, null, 'played'), 'invalid', question.exerciseType);
  }
});

it('reports malformed payloads and out-of-scope references by code and field path', () => {
  const q = fixture('look-and-choose');
  const cases = [
    [null, 'INVALID_SCHEMA'], [42, 'INVALID_SCHEMA'], [{ ...q, schemaVersion: 0 }, 'INVALID_SCHEMA'],
    [{ ...q, exerciseType: 'unregistered' }, 'INVALID_EXERCISE'], [{ ...q, difficulty: 'advanced' }, 'INVALID_DIFFICULTY'],
    [{ ...q, variantKey: 'contains spaces' }, 'INVALID_VARIANT_KEY'],
    [{ ...q, status: 'enabled' }, 'INVALID_STATUS'], [{ ...q, status: 'published' }, 'FIXTURE_PUBLICATION'],
    [{ ...q, lessonVersionId: 'wrong-version' }, 'INVALID_LESSON'], [{ ...q, activityId: 'unknown-activity' }, 'INVALID_LESSON'],
    [{ ...q, vocabularyTags: ['unknown'], grammarTags: ['also-unknown'] }, 'INVALID_CURRICULUM_TAG'],
    [{ ...q, source: { documentId: q.source.documentId, slides: [99] } }, 'INVALID_CURRICULUM_SOURCE'],
    [{ ...q, task: { ...q.task, options: [null] } }, 'INVALID_INTERACTION'],
    [{ ...q, contentKey: 'invented' }, 'INVALID_CONTENT_KEY'],
    [rekey({ ...q, prompt: { instruction: 'What color do you like?' } }), 'OPEN_ENDED'],
  ] as const;
  for (const [input, expected] of cases) {
    const result = validateQuestion(input, fixtureContext);
    assert.ok(result.errors.some(error => error.code === expected && typeof error.path === 'string' && error.message));
    assert.equal(result.question, undefined);
  }
});

it('detects bad choices, targets, pairs, counting scenes, order and placement', () => {
  const q = fixture('look-and-choose');
  assert.ok(codes(rekey({ ...q, task: { ...q.task, correctIds: [] } })).includes('INVALID_ANSWER'));
  assert.ok(codes(rekey({ ...q, task: { ...q.task, correctIds: ['absent'] } })).includes('INVALID_ANSWER'));
  assert.ok(codes(rekey({ ...q, task: { ...q.task, options: [{ id: 'a', label: 'A' }, { id: 'b', label: ' a ' }] } })).includes('AMBIGUOUS_LABEL'));
  const matching = fixture('matching-pairs');
  assert.ok(codes(rekey({ ...matching, task: { ...matching.task, pairs: { first: 'one', second: 'one' } } })).includes('INVALID_PAIRS'));
  const ordering = fixture('alphabet-ordering');
  assert.ok(codes(rekey({ ...ordering, task: { ...ordering.task, orders: [['token-2', 'token-1', 'token-0']] } })).includes('INVALID_ORDER'));
  const count = fixture('count-and-match');
  assert.ok(codes(rekey({ ...count, task: { ...count.task, total: 3 } })).includes('INVALID_COUNT'));
  const color = fixture('coloring-game');
  assert.ok(codes(rekey({ ...color, task: { ...color.task, targetIds: ['missing'] } })).includes('INVALID_COLORS'));
  const objects = fixture('hidden-objects');
  assert.ok(codes(rekey({ ...objects, task: { ...objects.task, correctIds: ['missing', 'b'] } })).includes('INVALID_TARGETS'));
  const placement = fixture('build-something');
  assert.ok(codes(rekey({ ...placement, task: { ...placement.task, pieces: [{ id: 'bad', label: 'Square', shape: 'square' }] } })).includes('INVALID_SHAPES'));
});

it('separates required media errors and optional audio warnings, and skips failed playback without an incorrect attempt', () => {
  const listening = fixture('listen-and-choose');
  assert.ok(codes(rekey({ ...listening, audio: undefined })).includes('MISSING_AUDIO'));
  assert.ok(validateQuestion(listening, { ...fixtureContext, audioAssets: [] }).errors.some(issue => issue.code === 'MISSING_AUDIO'));
  assert.ok(codes(rekey({ ...listening, visual: { kind: 'asset', assetId: 'missing', alt: 'Missing art' } })).includes('MISSING_ASSET'));
  const optional = rekey({ ...fixture('look-and-choose'), audio: { ...listening.audio!, required: false, approvedAssetId: undefined } });
  const analyzed = validateQuestion(optional, fixtureContext);
  assert.ok(analyzed.question);
  assert.equal(analyzed.warnings[0]?.code, 'OPTIONAL_AUDIO');
  assert.equal(evaluate(listening, 'opt-a', 'unavailable'), 'skipped-audio');
  assert.equal(evaluate(listening, 'opt-a'), 'invalid');
  assert.deepEqual(summarizeEvaluation(['skipped-audio', 'invalid']), { firstAttemptCorrect: null, completed: false, attempts: 0, skippedAudio: true });
  assert.deepEqual(summarizeEvaluation(['incorrect', 'correct']), { firstAttemptCorrect: false, completed: true, attempts: 2, skippedAudio: false });
});

it('uses semantic content and stable IDs independently of answer ordering', () => {
  const q = fixture('look-and-choose');
  const reordered = { ...q, task: { ...q.task, options: [...q.task.options].reverse() } };
  assert.equal(contentKey(reordered), q.contentKey);
  assert.deepEqual(choicePresentation(reordered, 'a'), choicePresentation(q, 'a'));
  assert.ok(validateBank([q, reordered], fixtureContext).errors.some(issue => issue.code === 'DUPLICATE_ID'));
  const mirror = { ...reordered, questionId: 'equivalent', variantKey: 'alternative' };
  const duplicate = curatedBank([q, mirror], fixtureContext);
  assert.equal(duplicate.publicationAllowed, false);
  assert.deepEqual(duplicate.errors.map(issue => issue.code), ['DUPLICATE_CONTENT']);
  assert.equal(selectQuestions([q, mirror], fixtureContext, options).available, 1);
});

it('accepts explicit alternative sentences, distinct IDs for repeated letters and equivalent placements', () => {
  const exact = fixture('missing-letters');
  assert.equal(evaluate(exact, ' b '), 'incorrect');
  assert.equal(evaluate(exact, ' B '), 'correct');
  assert.equal(evaluate(fixture('fill-in-the-blank'), "  IT'S  AN OVAL!  "), 'correct');
  assert.equal(evaluate(fixture('fill-in-the-blank'), 'It is a oval.'), 'incorrect');
  const word = fixture('unscramble-words');
  assert.deepEqual(new Set(interactionPresentation(word, 'a').tokens), new Set(word.task.tokens.map(token => token.id)));
  assert.equal(evaluate(word, ['token-0', 'token-2', 'token-1', 'token-3']), 'correct');
  assert.equal(evaluate(word, ['token-0', 'token-1', 'token-1', 'token-3']), 'invalid');
  assert.equal(evaluate(fixture('read-and-find'), ['e', 'a']), 'correct');
  assert.equal(evaluate(fixture('build-something'), { left: 'y', right: 'x' }), 'correct');
  assert.equal(evaluate(fixture('matching-pairs'), { first: 'one', second: 'one' }), 'invalid');
});

it('keeps assessment view free of answer keys, private prose and listening transcripts', () => {
  const q = fixture('listen-and-choose');
  assert.equal(assessmentView(q, fixtureContext), undefined);
  const privateQuestion = rekey({ ...q, origin: 'curated', status: 'published', hint: 'private hint',
    prompt: { instruction: 'private transcript' } });
  assert.equal(assessmentView(privateQuestion, fixtureContext), undefined);
  const publishedContext = { ...fixtureContext, lessons: [{ ...contractScope, status: 'published' as const }] };
  const view = assessmentView(privateQuestion, publishedContext);
  assert.ok(view);
  assert.doesNotMatch(JSON.stringify(view), /private|contentKey|correctIds|feedback|hint/);
  assert.equal(view.audio?.failure, 'skip');
  assert.equal(assessmentView({ ...privateQuestion, status: 'archived' }, publishedContext), undefined);
  assert.equal(selectQuestions([privateQuestion], fixtureContext, { ...options, source: 'published' }).available, 0);
  assert.equal(selectQuestions([privateQuestion], publishedContext, { ...options, source: 'published' }).available, 1);
  const submission = { sessionId: 's1', submissionId: 'e1', questionId: q.questionId, questionVersion: 1, ordinal: 1, answer: 'opt-a' };
  assert.deepEqual(assessmentSubmission(submission), submission);
  assert.equal(assessmentSubmission({ ...submission, score: 100, role: 'admin' }), undefined);
  assert.equal(assessmentSubmission({ ...submission, ordinal: 0 }), undefined);
});

it('exercises verified number ranges, commutative addition, grammar and distractors', () => {
  const additions = generateQuestions(plan('basic-addition'), fixtureContext, 'a').questions;
  assert.equal(additions.length, 6);
  for (const q of additions) {
    assert.equal(q.task.kind, 'counting');
    assert.equal(q.visual.kind, 'scene');
    if (q.task.kind === 'counting' && q.visual.kind === 'scene') {
      assert.equal(q.task.total, q.visual.items.length);
      assert.equal(q.visual.groups?.length, 2);
      assert.equal(evaluate(q, q.task.total), 'correct');
      assert.equal(evaluate(q, q.task.total - 1), 'incorrect');
    }
  }
  const duplicatePair = plan('basic-addition');
  assert.equal(generateQuestions({ ...duplicatePair, pools: { ...duplicatePair.pools, additions: [[6, 5], [5, 6], [20, 20]] } },
    fixtureContext, 'x').questions.length, 1);
  const article = generateQuestions(plan('a-an'), fixtureContext, 'a').questions;
  assert.equal(evaluate(article.find(q => q.variantKey === 'article-oval')!, 'an'), 'correct');
  assert.equal(evaluate(article.find(q => q.variantKey === 'article-heart')!, 'an'), 'incorrect');
  const plural = generateQuestions(plan('singular-plural'), fixtureContext, 'a').questions.find(q => q.variantKey === 'noun-book-plural')!;
  assert.equal(evaluate(plural, 'Books'), 'correct');
  assert.equal(evaluate(plural, 'book'), 'incorrect');
  const there = generateQuestions(plan('there-is-there-are'), fixtureContext, 'a').questions.find(q => q.variantKey === 'there-pen-plural')!;
  assert.equal(evaluate(there, 'There are'), 'correct');
  assert.equal(evaluate(there, 'There is'), 'incorrect');
  for (const q of generateQuestions(plan('number-recognition'), fixtureContext, 'b').questions) {
    assert.equal(q.task.kind, 'choice');
    if (q.task.kind === 'choice') {
      assert.equal(new Set(q.task.options.map(option => option.label)).size, 4);
      assert.equal(q.task.correctIds.length, 1);
    }
  }
});

it('handles bounded generation, seed invariance of identity, missing curriculum scope and expansion', () => {
  const input = plan('alphabet-recognition');
  assert.deepEqual(generateQuestions(input, fixtureContext, 'same'), generateQuestions(input, fixtureContext, 'same'));
  const a = generateQuestions(input, fixtureContext, 'one'), b = generateQuestions(input, fixtureContext, 'two');
  assert.notDeepEqual(a.questions, b.questions);
  assert.deepEqual(new Set(a.questions.map(q => q.questionId)), new Set(b.questions.map(q => q.questionId)));
  assert.equal(generateQuestions(input, fixtureContext, 'a', 3).considered, 3);
  assert.equal(generateQuestions({ ...input, pools: {} }, fixtureContext, 'a').poolSize, 0);
  assert.equal(generateQuestions(input, fixtureContext, 'a', -1).questions.length, 0);
  assert.equal(generateQuestions(input, { ...fixtureContext, lessons: [] }, 'a').questions.length, 0);
  const future = { ...input.scope, curriculumId: 'future-curriculum', lessonId: 'lesson-92', lessonVersionId: 'lesson-92-v1' };
  const expanded = { ...fixtureContext, lessons: [...fixtureContext.lessons, future] };
  const result = generateQuestions({ ...input, scope: future }, expanded, 'future');
  assert.equal(selectQuestions(result.questions, expanded, { ...options, curriculumIds: [future.curriculumId] }).entries.length, 10);
  assert.equal(selectQuestions(result.questions, expanded, { ...options, curriculumIds: [input.scope.curriculumId] }).entries.length, 0);
});

it('allocates adaptive quotas, redistributes on cold start, and ignores other profiles and invalid history', () => {
  const pool = plans.slice(0, 4).flatMap(input => generateQuestions(input, fixtureContext, 'adaptive').questions);
  const wrong = pool.filter(q => q.primarySkill === 'spelling').slice(0, 8);
  const right = pool.filter(q => q.primarySkill === 'ordering').slice(0, 8);
  const history: HistoryEntry[] = [...wrong, ...right].map((q, index) => ({
    contentKey: q.contentKey, profileId: 'profile-a', sessionId: 'old', occurredAt: index,
    firstAttemptCorrect: index >= wrong.length,
  }));
  history.push({ ...history[0]!, contentKey: 'other-current', sessionId: 'newer', occurredAt: 100 },
    { ...history[0]!, contentKey: 'other-last', sessionId: 'latest', occurredAt: 110 });
  assert.deepEqual(allocateQuotas(20), { unseen: 12, weak: 5, review: 3 });
  const picked = selectQuestions(pool, fixtureContext, { ...options, mode: { mode: 'daily' }, history });
  assert.deepEqual(picked.selected, picked.target);
  assert.deepEqual(picked, selectQuestions(pool, fixtureContext, { ...options, mode: { mode: 'daily' }, history }));
  assert.ok(new Set(picked.entries.map(row => row.question.primarySkill)).size >= 3);
  const foreign = [...history.map(row => ({ ...row, profileId: 'someone-else' })), { ...history[0]!, occurredAt: Infinity },
    { ...history[0]!, firstAttemptCorrect: null }, { ...history[0]!, occurredAt: 400 }];
  const cold = selectQuestions(pool, fixtureContext, { ...options, history: foreign });
  assert.deepEqual(cold.selected, { unseen: 10, weak: 0, review: 0 });
  assert.ok(cold.entries.some(row => row.reason === 'redistributed'));
  const young = selectQuestions(pool, fixtureContext, { ...options, mode: { mode: 'mistakes', size: 10 }, history });
  assert.ok(young.entries.every(row => row.bucket === 'weak'));
  assert.equal(selectQuestions(pool, fixtureContext, { ...options, difficulty: 'hard', exerciseTypes: ['look-and-choose'] }).reason, 'empty-pool');
  assert.ok(selectQuestions(pool, fixtureContext, { ...options, difficulty: 'hard' }).entries.every(row => row.question.difficulty === 'hard'));
  assert.equal(selectQuestions(pool, fixtureContext, { ...options, source: 'published' }).available, 0);
});

it('avoids recent questions when alternatives exist and terminates an Endless pool without repetition', () => {
  const pool = generateQuestions(plan('alphabet-recognition'), fixtureContext, 'endless', 7).questions;
  const history = [{ profileId: options.profileId, sessionId: 'recent', contentKey: pool[0]!.contentKey,
    firstAttemptCorrect: false, occurredAt: 10 }];
  const first = selectQuestions(pool, fixtureContext, { ...options, history, mode: { mode: 'endless', batchSize: 4 } });
  assert.equal(first.entries.length, 4);
  assert.ok(first.entries.every(entry => !entry.recent));
  const second = selectQuestions(pool, fixtureContext, { ...options, history, mode: { mode: 'endless', batchSize: 4 },
    seen: { contentKeys: first.entries.map(entry => entry.question.contentKey) } });
  assert.equal(second.reason, 'pool-exhausted');
  assert.equal(second.entries.length, 3);
  assert.ok(second.entries.some(entry => entry.recent));
  const complete = [...first.entries, ...second.entries].map(entry => entry.question.contentKey);
  assert.equal(new Set(complete).size, 7);
  assert.equal(selectQuestions(pool, fixtureContext, { ...options, seen: { contentKeys: complete } }).reason, 'empty-pool');
});

it('stress-tests every configured template and selection across 128 seeds', t => {
  assert.deepEqual(new Set(plans.map(input => input.generator)), new Set(Object.keys(generatorRegistry)));
  let generated = 0;
  for (let seed = 0; seed < 128; seed++) {
    const pools = plans.map(input => generateQuestions(input, fixtureContext, 'stress-' + seed));
    for (const batch of pools) {
      assert.equal(batch.errors.length, 0);
      assert.ok(batch.questions.length > 0 && batch.considered <= 100);
      assert.equal(new Set(batch.questions.map(q => q.contentKey)).size, batch.questions.length);
      generated += batch.questions.length;
    }
    const all = pools.flatMap(batch => batch.questions);
    const selected = selectQuestions(all, fixtureContext, { ...options, seed: 'stress-' + seed });
    assert.equal(selected.entries.length, 10);
    assert.equal(new Set(selected.entries.map(row => row.question.contentKey)).size, 10);
  }
  t.diagnostic(`${plans.length * 128} generator runs, ${generated} validated candidates across runs, 128 selector runs`);
});
