import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { build } from 'esbuild';

// Only pointed at an explicitly marked isolated project with synthetic accounts.
const filename = process.argv[2] ?? '.local/api-test.json';
const fixture = JSON.parse(await readFile(filename, 'utf8'));
const { outputFiles } = await build({ entryPoints: ['frontend/services/auth-environment.ts'], bundle: true, write: false, format: 'esm' });
const code = outputFiles[0].text;
const { authEnvironment } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const environment = authEnvironment(fixture);
assert.ok(environment, 'The isolated API configuration must be valid.');
const origin = fixture.webOrigin ?? 'http://127.0.0.1:4282';
const parsedOrigin = new URL(origin);
assert.ok(parsedOrigin.origin === origin && (parsedOrigin.protocol === 'https:' ||
  (parsedOrigin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(parsedOrigin.hostname))),
  'Use an HTTPS origin or an HTTP loopback origin, without a path.');
const authEndpoint = environment.url + '/functions/v1/mirona-auth';
const client = () => createClient(environment.url, environment.publishableKey, { auth: {
  autoRefreshToken: false, persistSession: false, detectSessionInUrl: false,
} });
const api = connection => connection.schema('mirona_api');
const table = connection => connection.schema('mirona_v2');
const guest = client();
const marker = await api(guest).rpc('environment');
assert.ok(!marker.error && marker.data === environment.environment, 'Unexpected environment marker.');
const preflight = async requestOrigin => fetch(authEndpoint, { method: 'OPTIONS', redirect: 'error', headers: {
  Origin: requestOrigin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'apikey,content-type',
} });
const allowed = await preflight(origin);
assert.ok(allowed.ok && allowed.headers.get('access-control-allow-origin') === origin &&
  allowed.headers.get('access-control-allow-headers')?.toLowerCase().includes('apikey'), 'Configured frontend origin failed preflight.');
const denied = await preflight('https://unapproved.invalid');
assert.ok(denied.headers.get('access-control-allow-origin') === null, 'An unapproved browser origin received CORS permission.');
assert.ok((await table(guest).from('students').select('id')).error, 'Guest accessed the private student table.');
assert.ok((await api(guest).rpc('consume_student_device', { p_token: '0'.repeat(64) })).error,
  'Guest could use the server-only exchange.');

async function signIn(person) {
  assert.ok(typeof person?.email === 'string' && person.email.endsWith('@example.test'), 'Use a synthetic authentication fixture.');
  const connection = client();
  const result = await connection.auth.signInWithPassword({ email: person.email, password: person.password });
  assert.ok(!result.error && result.data.session, 'Synthetic staff sign-in failed.');
  return connection;
}
const [teacherA, teacherB, admin, revoked] = await Promise.all(
  [fixture.teacherA, fixture.teacherB, fixture.admin, fixture.revoked].map(signIn),
);
const options = classId => ({ p_org: fixture.org, p_class: classId });
const classRows = connection => table(connection).from('classes').select('id').eq('org_id', fixture.org);
const rosterA = await classRows(teacherA);
assert.ok(!rosterA.error && rosterA.data.some(row => row.id === fixture.classA) && !rosterA.data.some(row => row.id === fixture.classB),
  'Teacher A class scope failed.');
const rosterB = await classRows(teacherB);
assert.ok(!rosterB.error && rosterB.data.some(row => row.id === fixture.classB) && !rosterB.data.some(row => row.id === fixture.classA),
  'Teacher B class scope failed.');
assert.ok((await api(teacherA).rpc('export_roster', options(fixture.classB))).error, 'Cross-class export was allowed.');
assert.ok((await api(teacherA).rpc('assign_teacher', {
  ...options(fixture.classB), p_teacher: fixture.teacherProfileA,
})).error, 'Teacher assigned their own scope.');
assert.ok((await api(admin).rpc('release_lesson', {
  p_org: fixture.org, p_version: fixture.draftVersion, p_action: 'publish',
})).error, 'An AAL1 administrator could publish.');
const revokedClasses = await classRows(revoked);
assert.ok(revokedClasses.error || revokedClasses.data.length === 0, 'Revoked account saw classes.');

async function exchange(teacher, enrollment) {
  const issued = await api(teacher).rpc('issue_student_device', { p_org: fixture.org, p_enrollment: enrollment });
  assert.ok(!issued.error && issued.data?.token, 'Teacher failed to issue a device link.');
  const signInStudent = () => fetch(authEndpoint, {
    method: 'POST', redirect: 'error', headers: { origin, apikey: environment.publishableKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'activate-device', token: issued.data.token }),
  });
  const exchangeResult = await signInStudent();
  assert.ok(exchangeResult.ok, 'Student device exchange failed.');
  const student = client();
  const { access_token, refresh_token } = await exchangeResult.json();
  assert.ok(!(await student.auth.setSession({ access_token, refresh_token })).error, 'Provider session was invalid.');
  assert.ok(!(await signInStudent()).ok, 'The same device link could be reused.');
  return student;
}
const studentA = await exchange(teacherA, fixture.enrollmentA);
const studentB = await exchange(teacherB, fixture.enrollmentB);
const students = await table(studentA).from('students').select('id').eq('id', fixture.studentB);
assert.ok(students.error || students.data.length === 0, 'Student A read Student B data.');
assert.ok((await api(studentA).rpc('change_staff_grant', {
  p_org: fixture.org, p_profile: fixture.studentA, p_permission: 'content:publish', p_enabled: true,
})).error, 'Student A granted privileges.');
const drafts = await table(studentA).from('lesson_versions').select('id').eq('id', fixture.draftVersion);
assert.ok(drafts.error || drafts.data.length === 0, 'Student A read private draft content.');
assert.ok((await studentA.storage.from('mirona-draft-v2').download(fixture.draftObject)).error, 'Student A downloaded a private draft.');
const draftPath = fixture.draftObject.split('/').map(encodeURIComponent).join('/');
const direct = await fetch(environment.url + '/storage/v1/object/public/mirona-draft-v2/' + draftPath, { redirect: 'error' });
assert.ok(!direct.ok, 'The public draft URL returned an object.');

const session = randomUUID(), event = randomUUID();
const attempt = { p_org: fixture.org, p_session: session, p_event: event, p_ordinal: 1, p_option: fixture.wrongOption };
const opened = await api(studentA).rpc('start_verified_choice', {
  p_org: fixture.org, p_session: session, p_version: fixture.publishedVersion, p_activity: fixture.activity,
});
assert.ok(!opened.error && Array.isArray(opened.data?.questions) && !JSON.stringify(opened.data).includes('correctOption'), 'Verified fixture could not open safely.');
assert.ok((await api(studentB).rpc('submit_verified_choice', attempt)).error, 'Student B submitted for Student A.');
assert.ok((await api(studentA).rpc('submit_verified_choice', { ...attempt, p_score: 100 })).error, 'The API accepted a client score.');
const answer = await api(studentA).rpc('submit_verified_choice', attempt);
assert.ok(!answer.error && answer.data.correct === false, 'Server did not verify the wrong choice.');
const replay = await api(studentA).rpc('submit_verified_choice', attempt);
assert.ok(!replay.error && replay.data.correct === false && replay.data.eventId === event, 'Idempotent retry changed.');
assert.ok((await api(studentA).rpc('submit_verified_choice', { ...attempt, p_event: randomUUID() })).error, 'Duplicate answer was accepted.');

const saved = await teacherA.auth.getSession();
assert.ok(saved.data.session && !(await api(teacherA).rpc('close_session')).error, 'Server logout failed.');
const stale = await fetch(environment.url + '/rest/v1/classes?select=id', {
  headers: { 'Accept-Profile': 'mirona_v2', apikey: environment.publishableKey,
    Authorization: 'Bearer ' + saved.data.session.access_token }, redirect: 'error',
});
assert.ok(!stale.ok || (await stale.json()).length === 0, 'A closed session could still read classes.');
console.log('PASS: Supabase Auth, scoped REST, student exchange, Storage draft, verified attempts and revoked session.');
