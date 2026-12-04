import assert from 'node:assert/strict';
import { test } from 'node:test';
import { studioAudioManifest, studioColors, studioGenerationReport, studioLesson, studioLocalPracticeContext, studioQA, studioQuestions,
  studioSample, studioSandboxContext } from '../content/little-artist-studio';
import { studioScenes } from '../content/studio-scenes';
import { learningColors } from '../domain/questions/colors';
import { assessmentView, evaluate, stageTask, stageVisual } from '../domain/questions/evaluation';
import { planChallenge } from '../domain/assignments';
import { exerciseSnapshot, reduceExercise, restoreExercise, startExercise } from '../domain/questions/interaction';
import type { Action } from '../domain/questions/interaction';
import { contentKey } from '../domain/questions/keys';
import { validateQuestion } from '../domain/questions/validation';
import { resolveTutorial, validateTutorial } from '../domain/tutorials';
import { answerActions } from './exercise-cases';

test('Studio local practice selects ten listening questions while published eligibility still requires clips', () => {
  const challenge = studioSample.challenges.find(row => row.id === 'listening')!;
  const local = planChallenge(studioSample, challenge, studioLocalPracticeContext, 'studio-audio', 'test-profile', [], 1, 'lab');
  assert.equal(local.entries.length, 10);
  assert.equal(new Set(local.entries.map(row => row.question.contentKey)).size, 10);
  const q = { ...local.entries[0]!.question, status: 'published' as const };
  assert.ok(validateQuestion(q, studioLocalPracticeContext, 'lab').question);
  assert.equal(assessmentView(q, studioLocalPracticeContext), undefined);
  assert.equal(planChallenge(studioSample, challenge, studioLocalPracticeContext, 'studio-audio', 'test-profile', [], 1).entries.length, 0);
});

test('Studio uses the canonical five colors, verified cues and exactly thirteen audio-gated questions', () => {
  assert.equal(studioLesson.status, 'in-review');
  assert.deepEqual(studioColors.map(row => row.color), ['red', 'green', 'blue', 'yellow', 'purple']);
  assert.equal(new Set(studioColors.map(card => learningColors[card.color])).size, 5);
  assert.equal(studioQuestions.length, 80);
  assert.equal(new Set(studioQuestions.map(q => q.contentKey)).size, 80);
  assert.equal(studioQA.questions.length, 67);
  assert.equal(studioQA.errors.length, 13);
  assert.ok(studioQA.errors.every(issue => issue.code === 'MISSING_AUDIO'));
  assert.ok(studioAudioManifest.every(cue => cue.reviewStatus === 'draft' && cue.normalPath === null));
  for (const row of studioColors) {
    assert.equal(row.example.paint?.color, row.color);
    assert.equal(row.answer.text, "It's " + row.color + '.');
    assert.ok(studioQA.questions.some(q => q.exerciseType === 'coloring-game' && q.vocabularyTags.includes(row.id)));
  }
  for (const q of studioQuestions) {
    if (q.audio?.required) {
      assert.equal(q.prompt.text, undefined);
      assert.equal(evaluate(q, null, 'unavailable'), 'skipped-audio');
    }
    if (q.task.kind === 'choice' && q.visual.kind === 'scene') {
      assert.equal(q.task.options.find(row => q.task.kind === 'choice' && q.task.correctIds.includes(row.id))?.label,
        q.visual.items[0]!.paint?.color);
    }
    if (q.task.kind === 'sorting') {
      const { bins, items, destinations } = q.task;
      assert.ok(items.every(item => item.paint?.color === bins.find(bin => bin.id === destinations[item.id])?.paint?.color));
    }
    if (q.task.kind === 'objects' && q.visual.kind === 'scene') {
      const target = q.vocabularyTags[0]?.replace('color.', '');
      assert.deepEqual(q.task.correctIds, q.visual.items.filter(item => item.paint?.color === target).map(item => item.id));
    }
  }
});

test('Studio persists brush and region edits, validates scene versions and grades the whole canvas once', () => {
  const q = studioQuestions.find(row => row.exerciseType === 'coloring-game' && row.task.targetIds.length === 2)!;
  assert.equal(q.exerciseType, 'coloring-game');
  if (q.exerciseType !== 'coloring-game' || q.visual.kind !== 'scene') throw new Error('Painting fixture missing');
  const bad = { ...q, visual: { ...q.visual, sceneId: 'missing-scene' } };
  assert.ok(validateQuestion({ ...bad, contentKey: contentKey(bad) }, studioSandboxContext).errors.some(row => row.code === 'MISSING_ASSET'));
  const trace = (commands: readonly Action[], from = startExercise(q, 'paint.run')) =>
    commands.reduce((state, command) => reduceExercise(q, state, command), from);
  const first = q.task.targetIds[0]!, rightColor = q.task.colors[first]!;
  const state = trace([{ type: 'init' }, { type: 'pick', id: rightColor }, { type: 'place', id: first }]);
  assert.equal(state.draft.mapping[first], rightColor);
  assert.equal(state.events.filter(event => event.type === 'attempt').length, 0);
  const restored = restoreExercise(q, exerciseSnapshot(state))!;
  assert.deepEqual(restored.draft, state.draft);
  const cleared = trace([{ type: 'clear', id: first }], restored);
  assert.equal(cleared.draft.mapping[first], undefined);
  const finished = trace([...answerActions(q.task, q.visual), { type: 'submit' }, { type: 'resolve' }], cleared);
  assert.equal(finished.phase, 'completed');
  assert.equal(finished.events.filter(event => event.type === 'attempt').length, 1);
  assert.equal(Object.keys(studioScenes).length, 10);
});

test('Gallery missions use the shared reducer, with sorted and painted stages scoped to the correct canvas', () => {
  const q = studioQuestions.find(row => row.exerciseType === 'treasure-hunt')!;
  if (q.task.kind !== 'sequence') throw new Error('Gallery mission missing');
  assert.deepEqual(q.task.steps.map(stage => stageTask(stage).kind), ['objects', 'sorting', 'coloring']);
  let state = reduceExercise(q, startExercise(q, 'gallery.run'), { type: 'init' });
  for (const [i, stage] of q.task.steps.entries()) {
    for (const action of [...answerActions(stageTask(stage), stageVisual(stage)), { type: 'submit' }, { type: 'resolve' }] as Action[]) {
      state = reduceExercise(q, state, action);
    }
    assert.equal(state.stage, i);
    if (i < q.task.steps.length - 1) state = reduceExercise(q, state, { type: 'next-stage' });
  }
  assert.equal(state.phase, 'completed');
  assert.equal(state.events.filter(event => event.type === 'attempt').length, 3);
});

test('Studio generator reports validate exact candidates and every curated question resolves a compatible local tutorial', () => {
  const candidates = studioGenerationReport.flatMap(row => row.questions);
  assert.equal(candidates.length, 82);
  assert.equal(new Set(candidates.map(row => row.contentKey)).size, candidates.length);
  assert.deepEqual(studioGenerationReport.flatMap(row => row.errors), []);
  assert.equal(studioGenerationReport.find(row => row.exercise === 'listen-and-choose')?.questions.length, 0);
  for (const q of studioQuestions) {
    const tutorial = resolveTutorial(q.exerciseType, studioLesson.id, q);
    assert.deepEqual(validateTutorial(tutorial, q.exerciseType).errors, []);
    assert.ok(tutorial.colorDemo);
    if (tutorial.sample) {
      assert.equal(tutorial.sample.lessonId, 'tutorial');
      assert.ok(!studioQuestions.some(row => row.questionId === tutorial.sample?.questionId));
    }
  }
  assert.equal(resolveTutorial('coloring-game', studioLesson.id).title, 'Magic Paintbrush');
  assert.equal(resolveTutorial('balloon-pop', studioLesson.id, studioQuestions.find(row => row.exerciseType === 'balloon-pop' && row.audio?.required)).variant,
    'studio-listening');
});
