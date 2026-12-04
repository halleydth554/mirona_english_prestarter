import { it } from 'node:test';
import assert from 'node:assert/strict';
import { csv, csvCell, permits, rolePermissions } from '../domain/administration';
import type { Principal } from '../domain/administration';
import { lessonEntries, lessonPath, studentCatalog } from '../domain/catalog';
import { admin, demoData, teacher } from '../features/management/fixtures';
import { createMemoryAdministration } from '../services/administration';
import type { AdministrationRepository } from '../services/administration';

const clock = '2026-12-02T03:00:00.000Z';
const fixture = (): AdministrationRepository => createMemoryAdministration(demoData, () => clock);
const newStudent = { displayName: 'Demo learner 01', status: 'active' } as const;
const newClass = { code: ' elm-05 ', title: 'Elm Workshop', status: 'active' } as const;
const starterDraft = { unitId: 'unit-01', slug: 'future-lesson', order: 51, title: 'Future Lesson', summary: 'A synthetic starter.' };

it('creates separate student IDs for identical names and validates edits at the repository boundary', async () => {
  const repo = fixture();
  const a = await repo.saveStudent(admin, newStudent);
  const b = await repo.saveStudent(admin, newStudent);
  assert.notEqual(a.id, b.id);
  assert.equal((await repo.snapshot(admin)).students.filter(row => row.displayName === a.displayName).length, 3);
  await repo.saveStudent(admin, { displayName: 'Demo edit', status: 'inactive' }, a.id);
  assert.equal((await repo.snapshot(admin)).students.find(row => row.id === a.id)?.status, 'inactive');
  await assert.rejects(repo.saveStudent(admin, { ...newStudent, displayName: ' \t ' }), /Student name/);
  await assert.rejects(repo.saveStudent(admin, newStudent, 'invalid'), /unavailable/);
});

it('creates and edits classes, transfers atomically and keeps prior enrollments', async () => {
  const repo = fixture();
  const group = await repo.saveClass(admin, newClass);
  assert.equal(group.code, 'ELM-05');
  await assert.rejects(repo.saveClass(admin, newClass), /already used/);
  await repo.saveClass(admin, { ...newClass, title: 'Elm Morning' }, group.id);
  const student = await repo.saveStudent(admin, newStudent);
  await repo.placeStudent(admin, student.id, group.id);
  await assert.rejects(repo.placeStudent(admin, student.id, 'class-02'), /enrollment changed/);
  await assert.rejects(repo.placeStudent(admin, student.id, 'class-04', group.id), /must be active/);
  await repo.placeStudent(admin, student.id, 'class-02', group.id);
  const model = await repo.snapshot(admin);
  assert.deepEqual(model.enrollments.filter(row => row.studentId === student.id).map(row => [row.classId, row.endedAt ?? null]),
    [[group.id, clock], ['class-02', null]]);
  assert.equal(model.audit[0]?.action, 'Student transferred');
});

it('scopes teacher reads and writes to assigned classes, including direct record IDs and exports', async () => {
  const repo = fixture();
  const view = await repo.snapshot(teacher);
  assert.deepEqual(view.classes.map(row => row.id), ['class-01', 'class-02']);
  assert.ok(!view.students.some(row => row.id === 'learner-09'));
  assert.equal(view.lessonVersions.length, 0);
  await assert.rejects(repo.assignLesson(teacher, 'class-03', 'lesson-demo-01'), /unavailable/);
  await assert.rejects(repo.rosterCsv(teacher, 'class-03'), /unavailable/);
  await assert.rejects(repo.studentReport(teacher, { classId: 'class-01', studentId: 'learner-09' }), /unavailable/);
  await assert.rejects(repo.saveStudent(teacher, newStudent), /unavailable/);
  await assert.rejects(repo.assignTeacher(admin, 'invalid', 'class-03'), /unavailable/);
  await assert.rejects(repo.assignTeacher(admin, 'teacher-03', 'class-03'), /must be active/);
  await repo.assignTeacher(admin, teacher.id, 'class-03');
  await assert.rejects(repo.assignTeacher(admin, teacher.id, 'class-03'), /already assigned/);
  assert.ok((await repo.snapshot(teacher)).students.some(row => row.id === 'learner-09'));
});

it('adds new lessons through the published catalog without disturbing a live version during review', async () => {
  const repo = fixture();
  const rows = async () => (await repo.snapshot(admin)).lessonVersions;
  await assert.rejects(repo.createLesson(admin, { ...starterDraft, unitId: 'wrong' }), /unavailable/);
  await repo.createLesson(admin, starterDraft);
  await assert.rejects(repo.createLesson(admin, starterDraft), /slug/);
  const draft = (await rows()).find(row => row.content.title === starterDraft.title)!;
  const visible = async () => lessonEntries(studentCatalog(await repo.publishedCatalog(teacher)));
  assert.equal((await visible()).length, 1);
  await assert.rejects(repo.releaseLesson(admin, draft.id, 'publish'), /transition/);
  await repo.releaseLesson(admin, draft.id, 'submit');
  await assert.rejects(repo.releaseLesson(admin, draft.id, 'publish'), /objective/);
  await repo.releaseLesson(admin, draft.id, 'return');
  await assert.rejects(repo.editLesson(admin, draft.id, { ...starterDraft, starter: { objective: 'Learn A', glyph: 'A', word: 'moon' } }), /starts with/);
  await repo.editLesson(admin, draft.id, { ...starterDraft, starter: { objective: 'Learn A', glyph: 'A', word: 'apple' } });
  await repo.releaseLesson(admin, draft.id, 'submit');
  await repo.releaseLesson(admin, draft.id, 'publish');
  const newEntry = (await visible()).find(entry => entry.lesson.id === draft.lessonId)!;
  assert.match(lessonPath(newEntry.course, newEntry.unit, newEntry.lesson), /\/future-lesson$/);
  assert.equal(newEntry.lesson.order, 51);
  await repo.assignLesson(teacher, 'class-01', draft.lessonId);
  await repo.releaseLesson(admin, draft.id, 'revise');
  const v2 = (await rows()).find(row => row.lessonId === draft.lessonId && row.version === 2)!;
  await repo.editLesson(admin, v2.id, { title: 'Future Lesson Revised', summary: 'v2' });
  await repo.releaseLesson(admin, v2.id, 'submit');
  assert.equal((await visible()).find(entry => entry.lesson.id === draft.lessonId)?.lesson.version, 1);
  await repo.releaseLesson(admin, v2.id, 'publish');
  assert.equal((await visible()).find(entry => entry.lesson.id === draft.lessonId)?.lesson.version, 2);
  await repo.releaseLesson(admin, v2.id, 'archive');
  assert.equal((await visible()).length, 1);
  const archived = (await rows()).find(row => row.id === draft.id);
  assert.equal(archived?.content.title, 'Future Lesson');
  assert.equal((await repo.snapshot(teacher)).assignments[0]?.lessonVersionId, draft.id);
});

it('requires review before changing question publication and preserves referenced versions', async () => {
  const repo = fixture();
  await assert.rejects(repo.releaseQuestion(teacher, 'question-rev-02', 'publish'), /unavailable/);
  await repo.releaseLesson(admin, 'lesson-revision-02', 'publish');
  await assert.rejects(repo.releaseQuestion(admin, 'question-rev-01', 'archive'), /still references/);
  await repo.releaseQuestion(admin, 'question-rev-02', 'publish');
  await repo.releaseQuestion(admin, 'question-rev-02', 'revise');
  const versions = (await repo.snapshot(admin)).questions.filter(row => row.questionId === 'question-02');
  assert.deepEqual(versions.map(row => [row.version, row.status]), [[1, 'published'], [2, 'draft']]);
});

it('shows missing learning measurements as null and records scoped teacher comments without copying text to audit', async () => {
  const repo = fixture();
  const filters = { classId: 'class-01', studentId: 'learner-01' };
  await assert.rejects(repo.studentReport(teacher, { ...filters, from: '2026-02-30' }), /calendar date/);
  await assert.rejects(repo.studentReport(teacher, { ...filters, from: '2026-12-02', to: '2026-12-01' }), /start date/);
  await assert.rejects(repo.assignLesson(teacher, 'class-01', 'lesson-demo-03'), /published lesson/);
  await repo.addComment(teacher, filters.classId, filters.studentId, 'Synthetic note');
  const report = await repo.studentReport(teacher, filters);
  assert.equal(report.metrics, null);
  assert.deepEqual(report.lessonProgress, []);
  assert.equal(report.comments[0]?.body, 'Synthetic note');
  assert.ok(!JSON.stringify(await repo.snapshot(admin)).includes('Synthetic note'));
  assert.equal((await repo.studentReport(teacher, { ...filters, to: '2026-12-01' })).comments.length, 0);
});

it('enforces role envelope, ownership, organization and explicit grants for frontend checks', async () => {
  const orgId = admin.orgId;
  const student: Principal = { id: 'student', role: 'student', orgId, studentId: 'mine', permissions: rolePermissions.student };
  const guest: Principal = { id: 'guest', role: 'guest', orgId: '', permissions: rolePermissions.guest };
  assert.equal(permits(guest, 'catalog:read', { orgId, published: true }), false);
  assert.equal(permits(guest, 'catalog:read', { orgId, published: true, publicAccess: true }), true);
  assert.equal(permits(guest, 'catalog:read', { orgId, published: false }), false);
  assert.equal(permits(student, 'learning:write', { orgId, studentId: 'mine' }), true);
  assert.equal(permits(student, 'learning:read', { orgId, studentId: 'someone-else' }), false);
  assert.equal(permits({ ...teacher, permissions: ['content:edit'] }, 'content:edit', { orgId, classId: 'class-01' }, demoData.teacherAssignments), false);
  assert.equal(permits(admin, 'account:manage', { orgId: 'another' }), false);
  await assert.rejects(fixture().snapshot({ ...admin, orgId: 'another' }), /unavailable/);
  await assert.rejects(fixture().releaseLesson({ ...admin, permissions: ['content:edit'] }, 'lesson-revision-02', 'publish'), /unavailable/);
});

it('quotes CSV fields and neutralizes spreadsheet formulas, including from the roster export', async () => {
  assert.equal(csvCell(' a,"b"'), '" a,""b"""');
  assert.equal(csvCell('\t=1'), '"\'\t=1"');
  assert.equal(csvCell('  +1'), '"\'  +1"');
  assert.equal(csvCell('-1'), '"\'-1"');
  assert.equal(csvCell(-1), '"-1"');
  assert.equal(csvCell('＠demo'), '"\'＠demo"');
  assert.equal(csv([['a', 'b'], ['c', 'd']]), '"a","b"\r\n"c","d"\r\n');
  const repo = fixture();
  const student = await repo.saveStudent(admin, { ...newStudent, displayName: '=1+1' });
  await repo.placeStudent(admin, student.id, 'class-01');
  assert.match(await repo.rosterCsv(teacher, 'class-01'), /"'=1\+1"/);
});
