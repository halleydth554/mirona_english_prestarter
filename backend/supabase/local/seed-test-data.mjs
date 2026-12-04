import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { totp } from './totp.mjs';
import { localDatabase } from './database.mjs';

const settings = JSON.parse(readFileSync(0, 'utf8').trim());
const base = new URL(settings.API_URL);
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname) && base.origin === 'http://' + base.hostname + ':45431' &&
  base.pathname === '/' && !base.search && !base.hash);
const sql = localDatabase(settings.DB_URL);

const client = key => createClient(base.origin, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const api = connection => connection.schema('mirona_api');
const marker = await api(client(settings.PUBLISHABLE_KEY ?? settings.ANON_KEY)).rpc('environment');
assert.equal(marker.data, 'local', 'Missing Mirona Local marker.');
const service = client(settings.SECRET_KEY ?? settings.SERVICE_ROLE_KEY);
const filename = fileURLToPath(new URL('../../../.local/local-fixture.json', import.meta.url));
const fixture = existsSync(filename) ? JSON.parse(await readFile(filename, 'utf8')) : {
  teacher: { email: 'mirona-local-teacher@example.test', password: randomBytes(24).toString('base64url') },
  admin: { email: 'mirona-local-admin@example.test', password: randomBytes(24).toString('base64url') },
};
assert.equal(fixture.teacher.email, 'mirona-local-teacher@example.test');
assert.equal(fixture.admin.email, 'mirona-local-admin@example.test');
const persist = () => writeFile(filename, JSON.stringify(fixture, null, 2) + '\n', { mode: 0o600 });
await persist();

async function staff(person) {
  const login = client(settings.PUBLISHABLE_KEY ?? settings.ANON_KEY);
  const signIn = () => login.auth.signInWithPassword(person);
  let result = await signIn();
  if (result.error?.code === 'invalid_credentials') {
    const created = await service.auth.admin.createUser({ ...person, email_confirm: true, app_metadata: { mirona_fixture: 'phase-6d2' } });
    assert.ok(created.data.user, 'Could not create synthetic staff account (' + created.error?.code + ').');
    result = await signIn();
  }
  assert.ok(result.data.user, 'Synthetic staff sign-in failed (' + (result.error?.code ?? result.error?.status ?? 'no user') + ').');
  assert.equal(result.data.user.app_metadata?.mirona_fixture, 'phase-6d2', 'Staff account lacks the local fixture marker.');
  return { login, subject: result.data.user.id };
}

const teacher = await staff(fixture.teacher);
const admin = await staff(fixture.admin);
assert.ok([teacher.subject, admin.subject].every(id => /^[a-f0-9-]{36}$/.test(id)));
sql(['-v', 'teacher_subject=' + teacher.subject, '-v', 'admin_subject=' + admin.subject,
  '-f', fileURLToPath(new URL('./seed-test-data.sql', import.meta.url))]);

const listed = await admin.login.auth.mfa.listFactors();
assert.ok(!listed.error, 'Local Admin factors unavailable.');
let factor = listed.data.totp[0]?.id;
if (factor) assert.equal(fixture.adminFactorId, factor, 'Existing verified local Admin factor is outside this fixture.');
else {
  for (const pending of listed.data.all.filter(item => item.status === 'unverified' && item.id === fixture.adminFactorId)) {
    assert.ok(!(await admin.login.auth.mfa.unenroll({ factorId: pending.id })).error, 'Could not clear unfinished fixture enrollment.');
  }
  const enrolled = await admin.login.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Mirona Local Phase 6D.2' });
  assert.ok(enrolled.data?.totp?.secret, 'Could not enroll local Admin TOTP.');
  factor = enrolled.data.id;
  fixture.adminFactorId = factor;
  fixture.adminTotp = enrolled.data.totp.secret;
  await persist();
}
const verified = await admin.login.auth.mfa.challengeAndVerify({ factorId: factor, code: totp(fixture.adminTotp) });
assert.ok(!verified.error && verified.data?.access_token, 'Local Admin TOTP verification failed.');
sql(['-v', 'subject=' + admin.subject, '-v', 'factor=' + factor], `
update mirona_v2.profiles p set admin_enabled=true
where p.org_id='60000000-0000-4000-8000-000000000001' and p.id='60000000-0000-4000-8000-000000000011'
  and p.auth_subject=:'subject' and exists(
    select 1 from auth.mfa_factors f where f.user_id=p.auth_subject and f.id=:'factor' and f.status='verified'
  );
`);

const org = '60000000-0000-4000-8000-000000000001';
const roster = JSON.parse(sql(['-c', `
  select coalesce(json_agg(json_build_object('id',d.student_id,'code',d.student_code,'enrollment',e.id,
    'linked',p.auth_subject is not null,'classId',e.class_id) order by d.student_code),'[]')
  from mirona_v2.beta_student_details d join mirona_v2.profiles p on p.org_id=d.org_id and p.id=d.student_id
  join mirona_v2.enrollments e on e.org_id=d.org_id and e.student_id=d.student_id and e.ended_at is null
  where d.org_id='${org}' and d.student_code between 'G101-01' and 'G101-07'`]));
assert.equal(roster.length, 7, 'Expected seven synthetic learners.');
const storageSettings = await admin.login.auth.getSession();
for (const row of roster.filter(item => !item.linked)) {
  const result = await fetch(base.origin + '/functions/v1/mirona-auth', {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:4282',
      apikey: settings.PUBLISHABLE_KEY ?? settings.ANON_KEY, Authorization: 'Bearer ' + storageSettings.data.session.access_token },
    body: JSON.stringify({ action: 'provision-student', orgId: org, profileId: row.id }),
  });
  assert.ok(result.ok, 'Authorized local student provisioning returned HTTP ' + result.status + '.');
}

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64');
const key = 'synthetic/phase-6d2.png';
const digest = createHash('sha256').update(png).digest('hex');
for (const [bucket, id, version, status] of [
  ['mirona-approved-v2', '60000000-0000-4000-8000-000000000601', '60000000-0000-4000-8000-000000000201', 'approved'],
  ['mirona-draft-v2', '60000000-0000-4000-8000-000000000602', '60000000-0000-4000-8000-000000000501', 'draft'],
]) {
  const upload = await service.storage.from(bucket).upload(key, png, { contentType: 'image/png', upsert: true });
  assert.ok(!upload.error, 'Local Storage fixture upload failed (' + bucket + ').');
  sql(['-v','bucket='+bucket,'-v','asset='+id,'-v','version='+version,'-v','status='+status,
    '-v','size='+png.length,'-v','digest='+digest,'-v','key='+key], `
insert into mirona_v2.media_assets(org_id,id,kind,content_type,bucket,object_key,bytes,sha256,source,license,status)
values ('${org}',:'asset','image','image/png',:'bucket',:'key',:'size',:'digest','Local fixture','Synthetic test',:'status')
on conflict do nothing;
insert into mirona_v2.lesson_media values ('${org}',:'version',:'asset','fixture') on conflict do nothing;
`);
}
fixture.org = org;
fixture.classId = roster[0].classId;
fixture.learners = roster.map(({ id, code, enrollment }) => ({ id, code, enrollment }));
await persist();
console.log('Local seed ready: G1 01, seven learners, Teacher, MFA Admin, three synthetic Explore lessons and two Storage objects.');
