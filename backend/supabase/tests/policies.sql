\set ON_ERROR_STOP on
begin;
insert into mirona_v2.environment(name) values ('local');
create schema test_boundary;
grant usage on schema test_boundary to anon,authenticated,service_role;
create function test_boundary.id(n integer) returns uuid language sql immutable
as $$select lpad(to_hex(n),32,'0')::uuid$$;
create function test_boundary.claims(subject integer,session integer,aal text,seconds integer default 900) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',test_boundary.id(subject),
    'session_id',test_boundary.id(session),'aal',aal,'exp',extract(epoch from now())::integer+seconds)::text,true);
end $$;
set local search_path=mirona_v2,test_boundary,pg_catalog;
insert into organizations(id,slug,name,public_catalog) values
  (id(1),'org-a','Synthetic A',true),(id(2),'org-b','Synthetic B',false);
insert into auth.users(id,email,email_confirmed_at) values
  (id(11),'a@students.mirona.invalid',now()),(id(12),'b@students.mirona.invalid',now()),
  (id(13),'teacher-a@example.test',now()),(id(14),'teacher-b@example.test',now()),
  (id(15),'admin@example.test',now()),(id(16),'revoked@example.test',now()),(id(17),'teacher-c@example.test',now());
insert into auth.sessions(id,user_id,created_at,not_after) values
  (id(111),id(11),now()-interval '1 hour',null),(id(112),id(12),now()-interval '1 hour',null),
  (id(113),id(13),now()-interval '1 hour',null),(id(114),id(14),now()-interval '1 hour',null),
  (id(115),id(15),now()-interval '1 hour',null),(id(116),id(16),now()-interval '1 hour',null),
  (id(117),id(13),now()-interval '1 hour',now()-interval '1 minute'),(id(118),id(17),now()-interval '1 hour',null);
insert into profiles(org_id,id,auth_subject,display_name,status,admin_enabled) values
  (id(1),id(21),id(11),'Learner A','active',false),(id(1),id(22),id(12),'Learner B','active',false),
  (id(1),id(23),id(13),'Teacher A','active',false),(id(1),id(24),id(14),'Teacher B','active',false),
  (id(1),id(25),id(15),'Admin','active',true),(id(1),id(26),id(16),'Revoked','inactive',false),
  (id(2),id(27),id(17),'Other tenant','active',false);
insert into user_roles(org_id,profile_id,role) values
  (id(1),id(21),'student'),(id(1),id(22),'student'),(id(1),id(23),'teacher'),(id(1),id(24),'teacher'),
  (id(1),id(25),'admin'),(id(1),id(26),'teacher'),(id(2),id(27),'teacher');
insert into staff_permissions(org_id,profile_id,permission,granted_by)
  select id(1),id(25),g,id(25) from unnest(array['accounts:manage','roles:manage','content:read','content:edit',
    'content:review','content:publish','roster:read','roster:write','reports:export','audit:read']) g;
insert into students values (id(1),id(21)),(id(1),id(22));
insert into student_access(org_id,student_id,locator,digest,expires_at,consumed_at,allowed_session_id) values
  (id(1),id(21),'000000000011',sha256('initial-a'::bytea),now()+interval '1 hour',now()-interval '1 hour',id(111)),
  (id(1),id(22),'000000000012',sha256('initial-b'::bytea),now()+interval '1 hour',now()-interval '1 hour',id(112));
insert into teachers values (id(1),id(23)),(id(1),id(24)),(id(1),id(26)),(id(2),id(27));
insert into classes(org_id,id,title,code) values
  (id(1),id(31),'Class A','A'),(id(1),id(32),'Class B','B'),(id(2),id(33),'Other Class','C');
insert into enrollments(org_id,student_id,class_id,started_at) values
  (id(1),id(21),id(31),now()-interval '10 days'),(id(1),id(22),id(32),now()-interval '10 days');
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values
  (id(1),id(23),id(31),now()-interval '10 days'),(id(1),id(24),id(32),now()-interval '10 days'),
  (id(1),id(26),id(31),now()-interval '10 days'),(id(2),id(27),id(33),now()-interval '10 days');
insert into curricula(org_id,id,slug,title,display_order) values (id(1),id(41),'early','Early English',1);
insert into courses(org_id,id,curriculum_id,slug,title,display_order) values (id(1),id(42),id(41),'intro','Intro',1);
insert into units(org_id,id,course_id,slug,title,display_order) values (id(1),id(43),id(42),'letters','Letters',1);
insert into lessons(org_id,id) values (id(1),id(44)),(id(1),id(45));
insert into lesson_placements values (id(1),id(43),'letters',id(44),1),(id(1),id(43),'draft',id(45),2);
insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by) values
  (id(1),id(46),id(44),1,'published','Published example','Synthetic summary',id(25)),
  (id(1),id(47),id(45),1,'draft','Draft example','Synthetic summary',id(25));
update lessons set live_version_id=id(46) where id=id(44);
insert into activities(org_id,lesson_version_id,activity_key,registry_key,display_order) values
  (id(1),id(46),'pick','choice',1),(id(1),id(47),'explore','explore',1);
insert into questions(org_id,id,external_key) values (id(1),id(51),'question');
insert into question_versions(org_id,id,question_id,version,status,registry_key,skill_key,difficulty,payload) values
  (id(1),id(52),id(51),1,'published','choice','reading','starter',
   '{"prompt":"Pick A","correctOption":"a","options":[{"id":"a","label":"A"},{"id":"b","label":"B"}]}');
insert into lesson_questions values (id(1),id(46),id(52));
insert into media_assets(org_id,id,kind,content_type,bucket,object_key,bytes,sha256,source,license,status) values
  (id(1),id(61),'image','image/png','mirona-approved-v2','approved.png',200,repeat('0',64),'synthetic','test','approved'),
  (id(1),id(62),'image','image/png','mirona-draft-v2','draft.png',200,repeat('0',64),'synthetic','test','draft');
insert into lesson_media values (id(1),id(46),id(61),'prompt'),(id(1),id(47),id(62),'prompt');
insert into storage.objects(bucket_id,name) values ('mirona-approved-v2','approved.png'),('mirona-draft-v2','draft.png');

set local role anon;
do $$
begin
  if (select count(*) from mirona_api.published_catalog(id(1)))<>1
    or exists(select 1 from mirona_api.published_catalog(id(1)) where version_id=id(47))
    or exists(select 1 from mirona_api.published_catalog(id(2))) then raise exception 'Guest catalog scope'; end if;
  begin perform 1 from profiles; raise exception 'Guest private read'; exception when insufficient_privilege then null; end;
  perform set_config('test.storage_operation','object.get_authenticated',true);
  if (select count(*) from storage.objects)<>1 or exists(select 1 from storage.objects where name='draft.png')
    then raise exception 'Guest storage scope'; end if;
  perform set_config('test.storage_operation','object.sign',true);
  if exists(select 1 from storage.objects) then raise exception 'Signing not restricted'; end if;
end $$;
reset role;

set local role authenticated;
select test_boundary.claims(11,111,'aal1');
do $$
declare started jsonb; answered jsonb;
begin
  if (select count(*) from students)<>1 or exists(select 1 from students where id=id(22)) then raise exception 'Student cross-read'; end if;
  if exists(select 1 from lesson_versions) or exists(select 1 from question_versions) then raise exception 'Private tables visible to Student'; end if;
  begin insert into user_roles(org_id,profile_id,role) values(id(1),id(21),'admin');
    raise exception 'Role escalation'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.change_staff_grant(id(1),id(21),'content:publish',true);
    raise exception 'Grant escalation'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.bind_account(id(1),id(23),id(11),'teacher');
    raise exception 'Self binding'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.start_verified_choice(id(1),id(71),id(47),'explore');
    raise exception 'Draft session'; exception when invalid_parameter_value then null; end;
  started:=mirona_api.start_verified_choice(id(1),id(71),id(46),'pick');
  if started::text like '%correctOption%' then raise exception 'Correct answer disclosed'; end if;
  if started<>mirona_api.start_verified_choice(id(1),id(71),id(46),'pick') then raise exception 'Start retry changed'; end if;
  begin perform mirona_api.submit_verified_choice(id(1),id(72),id(73),1,'a');
    raise exception 'Unknown session'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.submit_verified_choice(id(1),id(71),id(73),1,'not-listed');
    raise exception 'Unknown option'; exception when invalid_parameter_value then null; end;
  begin update learning_sessions set completed_at=now() where id=id(71);
    raise exception 'Client score write'; exception when insufficient_privilege then null; end;
  answered:=mirona_api.submit_verified_choice(id(1),id(71),id(73),1,'b');
  if answered->>'correct'<>'false' or answered<>mirona_api.submit_verified_choice(id(1),id(71),id(73),1,'b')
    then raise exception 'Invalid scoring or replay result'; end if;
  begin perform mirona_api.submit_verified_choice(id(1),id(71),id(73),1,'a');
    raise exception 'Conflicting replay'; exception when unique_violation then null; end;
  begin perform mirona_api.submit_verified_choice(id(1),id(71),id(74),1,'b');
    raise exception 'Duplicate answer'; exception when unique_violation then null; end;
  if (select count(*) from answer_attempts)<>1 then raise exception 'Unexpected stored attempts'; end if;
end $$;

select test_boundary.claims(12,112,'aal1');
do $$
begin
  if exists(select 1 from learning_sessions where id=id(71)) or exists(select 1 from answer_attempts)
    then raise exception 'Cross-student learning data'; end if;
  begin perform mirona_api.submit_verified_choice(id(1),id(71),id(75),1,'a');
    raise exception 'Cross-student submission'; exception when insufficient_privilege then null; end;
end $$;

select test_boundary.claims(13,113,'aal1');
do $$
begin
  if (select count(*) from classes)<>1 or exists(select 1 from classes where id=id(32) or org_id=id(2))
    or exists(select 1 from profiles where id=id(22)) then raise exception 'Cross-class or cross-tenant read'; end if;
  begin perform mirona_api.assign_teacher(id(1),id(23),id(32)); raise exception 'Teacher self assignment'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.export_roster(id(1),id(32)); raise exception 'Teacher cross-class export'; exception when insufficient_privilege then null; end;
  perform mirona_api.export_roster(id(1),id(31));
  begin perform mirona_api.issue_student_access(id(1),id(22)); raise exception 'Cross-class credential issuance'; exception when insufficient_privilege then null; end;
  -- Keep generated secrets only on this transaction's connection.
  perform set_config('test.credential',mirona_api.issue_student_access(id(1),id(21))::text,true);
  perform set_config('test.other_credential',mirona_api.issue_student_access(id(1),id(21))::text,true);
end $$;
select test_boundary.claims(14,114,'aal1');
do $$begin if exists(select 1 from learning_sessions where id=id(71)) then raise exception 'Teacher B saw Teacher A data'; end if; end$$;
select test_boundary.claims(26,116,'aal1');
do $$begin if exists(select 1 from classes) or (select status from mirona_api.me())<>'disabled' then raise exception 'Revoked actor'; end if; end$$;
select test_boundary.claims(13,117,'aal1');
do $$begin if exists(select 1 from classes) or (select status from mirona_api.me())<>'expired' then raise exception 'Expired DB session'; end if; end$$;
select test_boundary.claims(13,113,'aal1',-60);
do $$begin if exists(select 1 from classes) then raise exception 'Expired claim accepted'; end if; end$$;

select test_boundary.claims(15,115,'aal1');
do $$
begin
  if exists(select 1 from lesson_versions) or (select status from mirona_api.me())<>'mfa-required' then raise exception 'Admin MFA missing'; end if;
  begin perform mirona_api.release_lesson(id(1),id(47),'submit'); raise exception 'AAL1 publish'; exception when insufficient_privilege then null; end;
end $$;
select test_boundary.claims(15,115,'aal2');
do $$
begin
  if (select count(*) from classes)<>2 or (select count(*) from lesson_versions)<>2 then raise exception 'Admin organization scope'; end if;
  begin perform mirona_api.edit_draft(id(1),id(47),repeat('x',81),'summary'); raise exception 'Unsafe input length'; exception when invalid_parameter_value then null; end;
  perform set_config('test.storage_operation','object.get_authenticated',true);
  if not exists(select 1 from storage.objects where name='draft.png') then raise exception 'Draft access for authorized reviewer'; end if;
  begin insert into storage.objects(bucket_id,name) values ('mirona-draft-v2','arbitrary.png');
    raise exception 'Arbitrary storage write'; exception when insufficient_privilege then null; end;
  perform mirona_api.release_lesson(id(1),id(47),'submit');
  begin perform mirona_api.release_lesson(id(1),id(47),'publish'); raise exception 'Unapproved media published'; exception when invalid_parameter_value then null; end;
  perform mirona_api.release_lesson(id(1),id(46),'archive');
  if exists(select 1 from mirona_api.published_catalog(id(1))) then raise exception 'Archived content exposed'; end if;
  if not exists(select 1 from audit_events where action='roster_export') or not exists(select 1 from audit_events where action='lesson_archive')
    then raise exception 'Missing audited results'; end if;
end $$;
reset role;

delete from mirona_v2.lesson_media where lesson_version_id=id(47);
set local role authenticated;
select test_boundary.claims(15,115,'aal2');
do $$
begin
  perform mirona_api.release_lesson(id(1),id(47),'publish');
  if not exists(select 1 from mirona_api.published_catalog(id(1)) where version_id=id(47))
    then raise exception 'Authorized publication missing from catalog'; end if;
end $$;
reset role;

set local role service_role;
do $$
declare first jsonb:=current_setting('test.credential')::jsonb; second jsonb:=current_setting('test.other_credential')::jsonb;
begin
  if mirona_api.consume_student_access(first->>'student_code',first->>'access_code') is not null then raise exception 'Reset did not invalidate previous codes'; end if;
  for i in 1..6 loop
    if mirona_api.consume_student_access(second->>'student_code',repeat('f',32)) is not null then raise exception 'Bad credential accepted'; end if;
  end loop;
  if mirona_api.consume_student_access(second->>'student_code',second->>'access_code') is not null then raise exception 'Credential throttle bypass'; end if;
end $$;
reset role;
set local role authenticated;
select test_boundary.claims(13,113,'aal1');
do $$begin perform set_config('test.single_use',mirona_api.issue_student_access(id(1),id(21))::text,true); end$$;
reset role;
set local role service_role;
do $$
declare access_data jsonb:=current_setting('test.single_use')::jsonb;
begin
  if mirona_api.consume_student_access(access_data->>'student_code',access_data->>'access_code')
    is distinct from 'a@students.mirona.invalid' then raise exception 'Valid code rejected'; end if;
  if mirona_api.consume_student_access(access_data->>'student_code',access_data->>'access_code') is not null
    then raise exception 'Credential replay'; end if;
  if mirona_api.activate_student_session(access_data->>'student_code',id(112)) then raise exception 'Another learner session was activated'; end if;
end $$;
reset role;
insert into auth.sessions(id,user_id,created_at) values (id(119),id(11),clock_timestamp());
set local role service_role;
do $$
declare access_data jsonb:=current_setting('test.single_use')::jsonb;
begin
  if not mirona_api.activate_student_session(access_data->>'student_code',id(119)) then raise exception 'Verified exchange was not activated'; end if;
end $$;
reset role;
set local role authenticated;
select test_boundary.claims(11,119,'aal1');
do $$begin if (select count(*) from students)<>1 then raise exception 'Activated student session cannot read its own profile'; end if; end$$;
reset role;
do $$
begin
  begin update mirona_v2.lesson_versions set title='Changed history' where id=id(46);
    raise exception 'Archived payload mutation'; exception when check_violation then null; end;
  begin update mirona_v2.question_versions set payload='{}' where id=id(52);
    raise exception 'Published question mutation'; exception when check_violation then null; end;
end $$;
set local role authenticated;
select test_boundary.claims(11,111,'aal1');
do $$begin if exists(select 1 from students) then raise exception 'Reset did not revoke previous session'; end if; end$$;
select test_boundary.claims(13,113,'aal1');
select mirona_api.close_session();
do $$begin if exists(select 1 from classes) then raise exception 'Server logout did not revoke session'; end if; end$$;
reset role;
rollback;
