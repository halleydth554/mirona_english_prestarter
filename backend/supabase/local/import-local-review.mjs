import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { localDatabase } from './database.mjs';

const settings = JSON.parse(readFileSync(0, 'utf8').trim());
assert.equal(settings.API_URL, 'http://127.0.0.1:45431');
const marker = await fetch(settings.API_URL + '/rest/v1/rpc/environment', {
  method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json',
    'Content-Profile': 'mirona_api', apikey: settings.PUBLISHABLE_KEY }, body: '{}',
});
assert.ok(marker.ok && await marker.json() === 'local');
const sql = localDatabase(settings.DB_URL);
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../../../frontend/content/local-review.ts', import.meta.url))],
  platform: 'node', bundle: true, format: 'esm', write: false,
});
const { localReviews } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const stableId = input => createHash('sha256').update(input).digest('hex').slice(0, 32);
const lessons = localReviews.map(({ lesson, bank, reading }) => {
  const questions = bank.flatMap(question => {
    if (question.task.kind !== 'choice' || question.task.selection !== 'single' || question.task.correctIds.length !== 1 ||
      question.audio?.required || question.exerciseType === 'find-the-mistake') return [];
    const fields = { contract: 'local-single-choice-v1', contentKey: question.contentKey, source: question.source,
      prompt: question.prompt, visual: question.visual, options: question.task.options, correctOption: question.task.correctIds[0] };
    assert.ok(fields.options.some(option => option.id === fields.correctOption));
    return [{ type: question.exerciseType, skill: question.primarySkill, key: question.questionId, fields }];
  });
  assert.ok(questions.length && reading.length, 'Review lesson has no compatible material: ' + lesson.slug);
  const content = { slug: lesson.slug, title: lesson.title, summary: lesson.summary, source: lesson.contentVersionId, reading, questions };
  return { ...content, id: stableId(JSON.stringify(content)) };
});
const script = readFileSync(new URL('./import-local-review.sql', import.meta.url), 'utf8');
const serialized = JSON.stringify(lessons).replaceAll("'", "''");
sql([], "select set_config('mirona.local_review_import','" + serialized + "',false);\n" + script);
for (const lesson of lessons) console.log(lesson.title + ': ' + lesson.questions.length + ' compatible choice questions');
