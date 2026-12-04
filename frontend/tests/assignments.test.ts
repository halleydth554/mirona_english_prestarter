import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog } from '../content/catalog';
import { publishedPractice } from '../content/practice';
import { cloneTemplate, planChallenge, reviewAssignment } from '../domain/assignments';
import type { AssignmentEnvironment, AssignmentInput, Template } from '../domain/assignments';
import { exploreGroups, lessonEntries } from '../domain/catalog';
import { rolePermissions } from '../domain/administration';
import type { Principal } from '../domain/administration';
import { contentKey } from '../domain/questions/keys';
import type { Question } from '../domain/questions/schema';
import { admin, demoData, teacher } from '../features/management/fixtures';
import { archiveAssignment, commitImport, inspectImport, publishedBank, releaseQuestion, saveAssignment,
  saveTemplate, studentAssignments } from '../services/assignment-workspace';
import type { Workspace } from '../services/assignment-workspace';
import { restoreSession } from '../domain/session';
import type { SessionHeader } from '../domain/session';

const scope = { kind: 'lesson', id: 'alphabet-warmup' } as const;
const unit = { kind: 'unit', id: 'first-letters' } as const;
const at = 1_800_000_000_000;
const blank: Workspace = { assignments: [], templates: [], questions: [], audit: [] };
const production = { ...publishedPractice, catalog };
const input: AssignmentInput = { classId: 'class-01', scope, title: 'Letter trail',
  challenges: [{ id: 'letters', exercise: 'look-and-choose', count: 2 }], completion: 'flexible', allowRetakes: true };
const student = (id: string): Principal => ({ id, orgId: demoData.organization.id, studentId: id,
  role: 'student', permissions: rolePermissions.student });
const draw = (changes: Partial<AssignmentInput> = {}) => ({ ...input, ...changes });

test('scope, availability, unique count and full Explore are independent', () => {
  assert.deepEqual(reviewAssignment(input, production).errors, []);
  assert.equal(reviewAssignment(draw({ scope: unit }), production).rows[0]?.available, 3);
  assert.equal(reviewAssignment(draw({ scope: { kind: 'course', id: 'first-adventure' } }), production).rows[0]?.available, 3);
  assert.match(reviewAssignment(draw({ challenges: [{ ...input.challenges[0]!, count: 10 }] }), production).errors.join(), /3 available/);
  assert.match(reviewAssignment(draw({ challenges: [{ ...input.challenges[0]!, exercise: 'balloon-pop' }] }), production).errors.join(), /0 available/);
  assert.deepEqual(exploreGroups(lessonEntries(catalog)[0]!.lesson).flatMap(group => group.items.map(item => item.text)), ['A', 'B', 'C']);
});

test('publishing verifies assigned class and target scope and preserves historical versions', () => {
  assert.throws(() => saveAssignment(blank, teacher, demoData, production, draw({ classId: 'class-03' }), at, 'publish'));
  assert.throws(() => saveAssignment(blank, teacher, demoData, production, draw({ studentId: 'learner-06' }), at, 'publish'));
  const first = saveAssignment(blank, teacher, demoData, production, input, at, 'publish');
  assert.equal(studentAssignments(student('learner-01'), demoData, first.state).length, 1);
  assert.equal(studentAssignments(student('learner-06'), demoData, first.state).length, 0);
  assert.equal(studentAssignments({ ...student('learner-01'), role: 'guest' }, demoData, first.state).length, 0);
  const draft = saveAssignment(first.state, teacher, demoData, production, draw({ title: 'Revised' }), at + 1, 'draft', first.value);
  assert.equal(studentAssignments(student('learner-01'), demoData, draft.state)[0]?.version, 1);
  const revised = saveAssignment(draft.state, teacher, demoData, production, draw({
    title: 'Revised', challenges: [{ ...input.challenges[0]!, count: 3 }],
  }), at + 2, 'publish', draft.value);
  assert.equal(studentAssignments(student('learner-01'), demoData, revised.state)[0]?.version, 2);
  assert.equal(revised.state.assignments.find(row => row.version === 1)?.challenges[0]?.count, 2);
  const archived = archiveAssignment(revised.state, teacher, demoData, revised.value, at + 3);
  assert.equal(studentAssignments(student('learner-01'), demoData, archived).length, 0);
  assert.equal(studentAssignments(student('learner-01'), demoData, archived, true).length, 2);
  assert.equal(archived.audit.length, 4);
});

test('templates require grants and clone without rewriting a published challenge', () => {
  const template: Template = { id: 'template1', status: 'published', scope, title: 'Starter', version: 1,
    completion: 'sequential', allowRetakes: false, challenges: input.challenges };
  assert.throws(() => saveTemplate(blank, teacher, demoData, template, production, at));
  const saved = saveTemplate(blank, admin, demoData, template, production, at);
  assert.throws(() => saveTemplate(saved, admin, demoData, template, production, at));
  const clone = cloneTemplate(saved.templates[0]!);
  assert.notEqual(clone[0], template.challenges[0]);
  assert.equal(clone[0]?.count, 2);
});

test('assignment selection pins unique scoped questions and supports cross-lesson resume', () => {
  const original = lessonEntries(catalog)[0]!;
  const second = { ...original.lesson, id: 'another-lesson', slug: 'another-lesson' };
  const nextScope = { ...publishedPractice.context.lessons[0]!, lessonId: second.id, lessonVersionId: second.id + '.v1' };
  const base = publishedPractice.bank[0]!;
  const next: Question = { ...base, questionId: 'another-choice', variantKey: 'another-choice', lessonId: second.id,
    lessonVersionId: nextScope.lessonVersionId, prompt: { instruction: 'Pick the beginning of apple.' } };
  const expanded: AssignmentEnvironment = { catalog: [{ ...original.curriculum, courses: [
    { ...original.course, units: [{ ...original.unit, lessons: [...original.unit.lessons, second] }] },
  ] }], bank: [...publishedPractice.bank, { ...next, contentKey: contentKey(next) }],
    context: { ...publishedPractice.context, lessons: [...publishedPractice.context.lessons, nextScope] } };
  const challenge = { ...input.challenges[0]!, count: 4 };
  const saved = saveAssignment(blank, teacher, demoData, expanded, draw({ scope: unit, challenges: [challenge] }), at, 'publish').value;
  const plan = (seed: string) => planChallenge(saved, challenge, expanded.context, seed, 'profile-a', [], at).entries.map(row => row.question);
  const questions = plan('stable');
  assert.deepEqual(plan('stable'), questions);
  assert.equal(questions.length, 4);
  assert.equal(new Set(questions.map(row => row.contentKey)).size, 4);
  assert.equal(new Set(questions.map(row => row.lessonId)).size, 2);
  assert.ok(new Set(Array.from({ length: 20 }, (_, index) => plan(String(index)).map(q => q.questionId).join())).size > 1);
  const header: SessionHeader = { schema: 1, id: 'run', profileId: 'profile-a', curriculumId: original.curriculum.id,
    lessonId: original.lesson.id, lessonVersionId: saved.lessonVersionIds[0]!, settings: { mode: 'exercise', exercise: challenge.exercise, difficulty: 'mixed' },
    seed: 'stable', createdAt: at, requested: 4, source: 'local-practice', policy: 'practice-v1', questions,
    assignment: { id: saved.id, version: saved.version, lessonVersionIds: saved.lessonVersionIds, challengeId: challenge.id,
      allowRetakes: true, assignmentTitle: saved.title } };
  const journal = [{ type: 'prepare', at }, { type: 'start', at }];
  assert.equal(restoreSession({ header, journal, revision: 1 }, 'profile-a', expanded.context, 'published')?.session.header.questions.length, 4);
  assert.equal(restoreSession({ header, journal, revision: 1 }, 'profile-b', expanded.context, 'published'), undefined);
});

test('structured import requires authorization, asset validity and a new version', () => {
  const q = publishedPractice.bank[0]!;
  const draft: Question = { ...q, variantKey: 'next-variant', questionVersion: 2, status: 'draft' };
  const json = (row: Question) => JSON.stringify({ schemaVersion: 1, questions: [{ ...row, contentKey: contentKey(row) }] });
  assert.throws(() => commitImport(blank, teacher, demoData, production, json(draft), at));
  assert.ok(inspectImport(json({ ...draft, visual: { kind: 'asset', assetId: 'unknown', alt: 'Object' } }), production, blank).errors.length);
  assert.ok(inspectImport(json({ ...draft, questionId: 'another-id', questionVersion: 1 }), production, blank).errors.length);
  const staged = commitImport(blank, admin, demoData, production, json(draft), at);
  assert.equal(staged.questions[0]?.status, 'draft');
  assert.equal(publishedBank(production.bank, staged.questions).find(row => row.questionId === q.questionId)?.questionVersion, 1);
  const checked = releaseQuestion(staged, admin, demoData, production, draft, 'in-review', at);
  const live = releaseQuestion(checked, admin, demoData, production, draft, 'published', at);
  assert.equal(publishedBank(production.bank, live.questions).find(row => row.questionId === q.questionId)?.questionVersion, 2);
  assert.ok(inspectImport(json(draft), production, live).errors.length);
});
