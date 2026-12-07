import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { totp } from '../local/totp.mjs';
import { localDatabase } from '../local/database.mjs';

const config = JSON.parse(await readFile('frontend/auth-config.json', 'utf8'));
assert.equal(config.environment, 'local');
assert.equal(config.url, 'http://127.0.0.1:45431');
assert.equal(config.webOrigin, 'http://127.0.0.1:4282');
const fixture = JSON.parse(await readFile('.local/local-fixture.json', 'utf8'));
const client = () => createClient(config.url, config.publishableKey, {
  auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
});
const api = c => c.schema('mirona_api');
const table = c => c.schema('mirona_v2');
const { org, classId, learners: [first, second] } = fixture;
const outsideClass = '60000000-0000-4000-8000-000000000002';
const approvedVersion = '60000000-0000-4000-8000-000000000201';
const asset = 'synthetic/phase-6d2.png';

function data(reply, label) {
  if (reply.error) throw new Error(label + ' failed (' + (reply.error.code ?? reply.error.status ?? 'request') + ').');
  return reply.data;
}
const guest = client();
assert.equal(data(await api(guest).rpc('environment'), 'Local marker'), 'local');
const sql = process.env.MIRONA_LOCAL_DB_URL ? localDatabase(process.env.MIRONA_LOCAL_DB_URL) : undefined;
if (sql) {
  const matches = sql(['-v','org='+org,'-v','class='+classId,'-v','first='+first.id,
    '-v','second='+second.id,'-v','enrollment='+first.enrollment], String.raw`
    begin;
    update mirona_v2.beta_student_details set login_name=U&'l\00ea local fixture'
      where org_id=:'org' and student_id=:'first';
    select mirona_v2.resolve_student_name(:'class', U&' LE\0302\00A0  LOCAL FIXTURE  ')=:'first'::uuid;
    update mirona_v2.beta_student_details set login_name=U&'l\00ea local fixture'
      where org_id=:'org' and student_id=:'second';
    select mirona_v2.resolve_student_name(:'class', U&'L\00ea local fixture') is null;
    update mirona_v2.beta_student_details set login_name='other local fixture'
      where org_id=:'org' and student_id=:'second';
    update mirona_v2.profiles set status='inactive' where org_id=:'org' and id=:'first';
    select mirona_v2.resolve_student_name(:'class', U&'L\00ea local fixture') is null;
    update mirona_v2.profiles set status='active' where org_id=:'org' and id=:'first';
    update mirona_v2.enrollments set ended_at=now() where org_id=:'org' and id=:'enrollment';
    select mirona_v2.resolve_student_name(:'class', U&'L\00ea local fixture') is null;
    rollback;
  `);
  assert.deepEqual(matches.split(/\r?\n/), ['t','t','t','t']);
  console.log('PASS PostgreSQL name normalization, duplicate names and inactive account/enrollment on the live local stack.');
}
const authSettings = await fetch(config.url + '/auth/v1/settings', { headers: { apikey: config.publishableKey }, redirect: 'error' });
assert.ok(authSettings.ok);
const authFlags = await authSettings.json();
assert.equal(authFlags.external.email, true);
assert.equal(authFlags.disable_signup, true);
const edge = (action, payload, origin = config.webOrigin, token) => fetch(config.url + '/functions/v1/mirona-auth', {
  method: 'POST', headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Origin: origin,
    ...(token ? { Authorization: 'Bearer ' + token } :
      config.publishableKey.startsWith('ey') ? { Authorization: 'Bearer ' + config.publishableKey } : {}) },
  body: JSON.stringify({ action, ...payload }), redirect: 'error',
});
assert.ok(!(await edge('identify-student', { name: 'Student 01', classId }, 'https://unapproved.invalid')).ok);
const listed = data(await api(guest).rpc('student_login_classes'), 'Public class list');
assert.deepEqual(listed, [{ id: classId, title: 'G1 01' }]);
for (const name of ['  Student   01  ', '??????? ??', 'Unknown synthetic name']) {
  const reply = await edge('identify-student', { name, classId });
  assert.equal(reply.status, 200, 'Public entry through Edge');
  assert.deepEqual(await reply.json(), { ok: true });
}
assert.ok(!(await edge('identify-student', { name: '', classId })).ok);
assert.equal((await edge('student-login', {})).status, 400, 'Retired code login Edge route');
assert.ok((await api(guest).rpc('consume_student_access', {})).error, 'Retired code login RPC');
const worlds = data(await api(guest).rpc('public_student_worlds', { p_class: classId }), 'Public worlds');
const review = worlds.some(world => world.local_review_key);
assert.equal(worlds.length, review ? 5 : 3);
assert.ok((await table(guest).from('students').select('id')).error);
assert.ok((await api(guest).rpc('beta_roster', { p_org: org, p_class: classId })).error);

const teacher = client(), admin = client();
const teacherSession = data(await teacher.auth.signInWithPassword(fixture.teacher), 'Teacher Auth');
assert.ok(teacherSession.session);
const adminSession = data(await admin.auth.signInWithPassword(fixture.admin), 'Admin password Auth');
assert.ok(adminSession.session);
assert.equal(data(await api(admin).rpc('me'), 'Admin AAL1 identity')[0].status, 'mfa-required');
assert.ok((await api(admin).rpc('export_roster', { p_org: org, p_class: classId })).error);
data(await admin.auth.mfa.challengeAndVerify({ factorId: fixture.adminFactorId, code: totp(fixture.adminTotp) }), 'Admin MFA');
assert.equal(data(await api(admin).rpc('me'), 'Admin AAL2 identity')[0].status, 'active');
assert.equal(data(await api(admin).rpc('export_roster', { p_org: org, p_class: classId }), 'Admin roster export').length, 7);
const draftVersion = '60000000-0000-4000-8000-000000000501';
const draftRow = data(await table(admin).from('lesson_versions').select('title,summary').eq('org_id', org).eq('id', draftVersion).single(),
  'Admin private curriculum read');
data(await api(admin).rpc('edit_draft', { p_org: org, p_version: draftVersion, p_title: draftRow.title, p_summary: draftRow.summary }), 'Admin draft edit');
assert.ok(data(await table(admin).from('question_versions').select('id').eq('org_id', org), 'Admin Question Bank').length >= 6);
assert.ok(data(await table(admin).from('audit_events').select('action').eq('org_id', org), 'Admin audit').length > 0);
assert.deepEqual(data(await table(teacher).from('classes').select('id').eq('org_id', org), 'Teacher classes'), [{ id: classId }]);
assert.ok((await api(teacher).rpc('beta_roster', { p_org: org, p_class: outsideClass })).error);
assert.ok((await edge('provision-student', { orgId: org, profileId: first.id }, config.webOrigin,
  teacherSession.session.access_token)).status === 403);
assert.equal(data(await api(teacher).rpc('beta_roster', { p_org: org, p_class: classId }), 'Teacher roster').length, 7);
async function saveAssignment(world, publish, count) {
  const args = { p_org: org, p_class: classId, p_version: world.version_id };
  const assignment = data(await api(teacher).rpc('beta_assignment_editor', args), 'Beta builder');
  assert.equal(assignment.can_publish, review);
  const exercise = Object.keys(assignment.available).find(type => assignment.available[type] >= count);
  assert.ok(exercise);
  const change = { ...args, p_expected: assignment.versions[0]?.revision ?? 0,
    p_challenges: [{ exercise, count }], p_publish: publish };
  const revision = data(await api(teacher).rpc('beta_save_assignment', change), 'Persist assignment');
  assert.equal(revision, change.p_expected + 1);
  return revision;
}
if (!review) await saveAssignment(worlds[0], false, 1);

async function issue(learner) {
  return data(await api(teacher).rpc('issue_student_device', { p_org: org, p_enrollment: learner.enrollment }), 'Staff device link');
}
async function activate(link) {
  const reply = await edge('activate-device', { token: link.token });
  assert.equal(reply.status, 200, 'Trusted activation');
  const student = client();
  data(await student.auth.setSession(await reply.json()), 'Trusted Supabase session');
  return student;
}
assert.ok(!(await edge('activate-device', { token: '0'.repeat(64) })).ok);
if (sql) {
  const expired = await issue(first);
  assert.equal(sql(['-v','device=' + expired.id,'-v','org=' + org], `
    update mirona_v2.student_devices set link_expires_at=now()-interval '1 second'
    where org_id=:'org' and id=:'device' returning 'expired';
  `), 'expired', 'Expire only the newly issued synthetic test link.');
  assert.equal((await edge('activate-device', { token: expired.token })).status, 401);
  console.log('PASS real Edge rejects the expired synthetic activation link.');
}
const revoked = await issue(first);
data(await api(teacher).rpc('revoke_student_device', {
  p_org: org, p_enrollment: first.enrollment, p_device: revoked.id,
}), 'Revoke pending link');
assert.ok(!(await edge('activate-device', { token: revoked.token })).ok);
const link = await issue(first);
const studentA = await activate(link);
const studentB = await activate(await issue(second));
assert.ok(!(await edge('activate-device', { token: link.token })).ok);
assert.equal(data(await api(studentA).rpc('student_portal_session'), 'Trusted context').identity.profile_id, first.id);
assert.equal(data(await api(studentB).rpc('student_portal_session'), 'Second learner context').identity.profile_id, second.id);
assert.ok(data(await studentA.auth.refreshSession(), 'Real refresh rotation').session);
assert.equal(data(await api(studentA).rpc('student_portal_session'), 'Trusted context after refresh').identity.profile_id, first.id);
assert.deepEqual(data(await table(studentA).from('students').select('id').eq('org_id', org), 'Student row scope'), [{ id: first.id }]);
assert.ok((await api(studentA).rpc('beta_roster', { p_org: org, p_class: classId })).error);
assert.equal(data(await api(studentA).rpc('beta_student_home', { p_org: org }), 'Trusted homepage').class_name, 'G1 01');

assert.equal(Boolean((await studentA.storage.from('mirona-approved-v2').download(asset)).error), review);
assert.ok((await studentA.storage.from('mirona-draft-v2').download(asset)).error);
assert.ok((await teacher.storage.from('mirona-draft-v2').download(asset)).error);
assert.ok(!(await admin.storage.from('mirona-draft-v2').download(asset)).error);
assert.ok((await studentA.storage.from('mirona-draft-v2').upload('synthetic/denied.png', new Uint8Array([0]), { contentType: 'image/png' })).error);

if (review) {
  for (const world of worlds) {
    await saveAssignment(world, false, 1);
    const revision = await saveAssignment(world, true, 2);
    const args = { p_org: org, p_lesson: world.lesson_id, p_revision: revision, p_challenge: 1 };
    assert.ok((await api(guest).rpc('open_local_practice', args)).error);
    assert.ok((await api(teacher).rpc('open_local_practice', args)).error);
    const run = data(await api(studentA).rpc('open_local_practice', args), 'Open assigned practice');
    assert.equal(run.total, 2);
    assert.equal(run.question.ordinal, 1);
    assert.equal(Object.hasOwn(run.question, 'correctOption'), false);
    assert.deepEqual(data(await api(studentA).rpc('open_local_practice', args), 'Resume practice'), run);
    assert.deepEqual(data(await api(studentA).rpc('open_local_practice', { ...args, p_attempt: 1 }), 'Resume exact attempt'), run);
    const newer = await saveAssignment(world, true, 1);
    assert.ok((await api(studentB).rpc('open_local_practice', args)).error, 'A superseded revision was opened without a prior run.');
    assert.deepEqual(data(await api(studentA).rpc('open_local_practice', args), 'Resume older revision'), run);
    let state = run;
    for (let ordinal = 1; ordinal <= run.total; ordinal++) {
      assert.equal(state.question.ordinal, ordinal);
      for (const option of state.question.options) {
        const answer = { p_org: org, p_session: run.session_id, p_event: randomUUID(), p_ordinal: ordinal, p_option: option.id };
        assert.ok((await api(studentB).rpc('answer_local_practice', answer)).error, 'Cross-student reply allowed.');
        state = data(await api(studentA).rpc('answer_local_practice', answer), 'Save practice reply');
        assert.deepEqual(data(await api(studentA).rpc('answer_local_practice', answer), 'Replay same reply'), state);
        if (state.correct) break;
      }
      assert.equal(state.correct, true);
    }
    assert.equal(state.completed, true);
    const rows = data(await api(teacher).rpc('beta_results', { p_org: org, p_class: classId }), 'Teacher result report');
    const row = rows.find(item => item.session_id === run.session_id);
    assert.equal(row.assignment_revision, revision);
    assert.equal(row.attempts, 2);
    assert.equal(row.first_correct, state.first_correct);
    assert.equal(row.retries, state.attempts - 2);
    assert.ok(newer > revision);
  }
  console.log('PASS all five local review lessons: publish, stable resume, trusted isolation, scoped results, retries and idempotency.');
} else {
  const session = randomUUID(), attempt = randomUUID();
  const started = data(await api(studentA).rpc('start_verified_choice', {
  p_org: org, p_session: session, p_version: approvedVersion, p_activity: 'local-choice',
}), 'Verified choice test activity');
assert.equal(started.questions.length, 1);
assert.equal(Object.hasOwn(started.questions[0], 'correctOption'), false);
const args = { p_org: org, p_session: session, p_event: attempt, p_ordinal: 1, p_option: 'a' };
assert.ok((await api(studentB).rpc('submit_verified_choice', args)).error);
const submitted = data(await api(studentA).rpc('submit_verified_choice', args), 'Server-verified fixture result');
assert.equal(submitted.correct, true);
assert.deepEqual(data(await api(studentA).rpc('submit_verified_choice', args), 'Idempotent result'), submitted);
const rows = data(await api(teacher).rpc('beta_results', { p_org: org, p_class: classId }), 'Teacher result report');
  assert.equal(rows.find(row => row.session_id === session)?.attempts, 1);
}
if (sql) {
  assert.equal(sql(['-v','device=' + link.id,'-v','org=' + org], `
    update mirona_v2.student_devices set session_expires_at=now()-interval '1 second'
    where org_id=:'org' and id=:'device' returning 'expired';
  `), 'expired', 'Expire only the synthetic session created by this test.');
  assert.equal(data(await api(studentA).rpc('student_portal_session'), 'Expired context').status, 'expired');
  assert.deepEqual(data(await table(studentA).from('students').select('id').eq('org_id', org), 'Expired row scope'), []);
}
data(await api(teacher).rpc('revoke_student_device', { p_org: org, p_enrollment: first.enrollment, p_device: link.id }), 'Device revoke');
assert.equal(data(await api(studentA).rpc('student_portal_session'), 'Revoked context').status, 'revoked');
assert.deepEqual(data(await table(studentA).from('students').select('id').eq('org_id', org), 'Revoked row scope'), []);
for (const c of [studentB, teacher, admin]) data(await api(c).rpc('close_session'), 'Close fixture session');
console.log('PASS real local Auth, MFA, Edge activation/replay/revoke, scoped RLS and Storage.');
