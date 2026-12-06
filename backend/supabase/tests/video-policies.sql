\set ON_ERROR_STOP on
begin;
insert into mirona_v2.environment(name) values ('local');
create schema video_test;
grant usage on schema video_test to anon,authenticated,service_role;
create function video_test.id(n integer) returns uuid language sql immutable
as $$select lpad(to_hex(n),32,'0')::uuid$$;
create function video_test.claim(n int, session int, assurance text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',video_test.id(n),'session_id',video_test.id(session),
    'aal',assurance,'exp',extract(epoch from now())::integer+900)::text,true)
$$;
set local search_path=mirona_v2,video_test,pg_catalog;
insert into organizations(id,slug,name) values(id(1),'video-test','Synthetic school');
insert into auth.users(id,email) values(id(11),'teacher@example.test'),(id(12),'student-a@students.mirona.invalid'),
  (id(13),'student-b@students.mirona.invalid'),(id(14),'admin@example.test');
insert into auth.sessions(id,user_id,created_at) values(id(111),id(11),now()),(id(112),id(12),now()),
  (id(113),id(13),now()),(id(114),id(14),now()),(id(115),id(12),now());
insert into profiles(org_id,id,display_name,auth_subject,admin_enabled) values
  (id(1),id(21),'Teacher',id(11),false),(id(1),id(22),'Synthetic A',id(12),false),
  (id(1),id(23),'Synthetic B',id(13),false),(id(1),id(24),'Admin',id(14),true);
insert into user_roles(org_id,profile_id,role) values(id(1),id(21),'teacher'),(id(1),id(22),'student'),
  (id(1),id(23),'student'),(id(1),id(24),'admin');
insert into teachers values(id(1),id(21));
insert into students values(id(1),id(22)),(id(1),id(23));
insert into staff_permissions(org_id,profile_id,permission,granted_by) values
  (id(1),id(24),'accounts:manage',id(24)),(id(1),id(24),'reports:read',id(24));
insert into classes(org_id,id,title,code,public_student_login) values(id(1),id(31),'Synthetic class','IN',true),(id(1),id(32),'Other class','OTHER',true);
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(id(1),id(21),id(31),now());
insert into enrollments(org_id,id,student_id,class_id,started_at) values(id(1),id(33),id(22),id(31),now()),(id(1),id(34),id(23),id(32),now());
insert into student_devices(org_id,enrollment_id,student_id,class_id,digest,link_expires_at,consumed_at,session_id,session_expires_at) values
  (id(1),id(33),id(22),id(31),sha256('synthetic-a'::bytea),now()+interval '1 day',now(),id(112),now()+interval '1 month'),
  (id(1),id(33),id(22),id(31),sha256('synthetic-a2'::bytea),now()+interval '1 day',now(),id(115),now()+interval '1 month'),
  (id(1),id(34),id(23),id(32),sha256('synthetic-b'::bytea),now()+interval '1 day',now(),id(113),now()+interval '1 month');
insert into curricula(org_id,id,slug,title,display_order) values(id(1),id(40),'test','Test',1);
insert into courses(org_id,id,curriculum_id,slug,title,display_order) values(id(1),id(41),id(40),'course','Course',1);
insert into units(org_id,id,course_id,slug,title,display_order) values(id(1),id(42),id(41),'unit','Unit',1);
insert into lessons(org_id,id) values(id(1),id(43));
insert into lesson_placements values(id(1),id(42),'alphabet-island',id(43),1);
insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by) values
  (id(1),id(45),id(43),1,'published','Synthetic lesson','Summary',id(21));
update lessons set live_version_id=id(45) where id=id(43);
insert into beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by,student_release) values(id(1),id(45),1,id(21),true);

set local role anon;
do $$ begin
  if has_function_privilege(current_user,'mirona_api.video_student_assignment(uuid,uuid)','execute')
    then raise exception 'Anonymous access to video metadata'; end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
  if has_table_privilege(current_user,'mirona_v2.video_submissions','select') or
    has_function_privilege(current_user,'mirona_api.video_drive_ready(uuid)','execute') or
    has_function_privilege(current_user,'mirona_api.video_claim(uuid,uuid,uuid,text)','execute')
    then raise exception 'Exposed video storage or transport privileges'; end if;
end $$;
select claim(11,111);
do $$ begin
  if mirona_api.video_assignment_readiness(id(1),id(31)) <> 'policy_required' then
    raise exception 'Missing video policy was not reported'; end if;
  begin
    perform mirona_api.video_assignment_readiness(id(1),id(32));
    raise exception 'Teacher accessed video setup for another class';
  exception when insufficient_privilege then null; end;
end $$;
select claim(14,114);
do $$ begin
  begin perform mirona_api.video_set_policy(id(1),'1','Synthetic notice'); raise exception 'Admin without MFA';
    exception when insufficient_privilege then null; end;
  if mirona_api.video_admin_setup_status(id(1),id(22)) is distinct from '{"can_manage": false}'::jsonb
    then raise exception 'Video setup status exposed without MFA'; end if;
end $$;
select claim(14,114,'aal2');
do $$ begin
  if mirona_api.video_admin_setup_status(id(1))->>'version' is not null
    then raise exception 'Unexpected video policy before setup'; end if;
  if mirona_api.video_admin_setup_status(id(2)) is distinct from '{"can_manage": false}'::jsonb
    then raise exception 'Cross-organization video setup status'; end if;
end $$;
select mirona_api.video_set_policy(id(1),'1','Synthetic notice');
select claim(11,111);
do $$ begin
  if mirona_api.video_assignment_readiness(id(1),id(31)) <> 'drive_required' then
    raise exception 'Unverified Drive was not reported'; end if;
  begin perform mirona_api.video_save_assignment(id(1),id(31),id(45),0,true,'Fixture','Instructions',null,true,true,true,null,null,null);
    raise exception 'Publishing before Drive verification'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.video_save_assignment(id(1),id(32),id(45),0,false,'Fixture','Instructions',null,true,true,true,null,null,null);
    raise exception 'Out-of-class assignment'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Exercise SQL authorization in an isolated transaction. No Drive file is created or asserted.
set local role service_role;
select mirona_api.video_drive_ready(id(1));
reset role;
set local role authenticated;
select claim(11,111);
do $$ begin
  if mirona_api.video_assignment_readiness(id(1),id(31)) <> 'ready' then
    raise exception 'Verified Drive was not reported'; end if;
end $$;
select mirona_api.video_save_assignment(id(1),id(31),id(45),0,true,'Fixture','Instructions',null,true,true,true,10,1048576,null);
select set_config('video_test.assignment',mirona_api.video_assignment_editor(id(1),id(31),id(45))->>'id',true) as assignment \gset
select claim(12,112);
do $$ declare a uuid:=current_setting('video_test.assignment')::uuid;
begin
  if mirona_api.video_student_assignment(id(1),id(43))->>'consent' is distinct from 'false' then raise exception 'Consent default'; end if;
  begin perform mirona_api.video_reserve(id(1),a,'camera','video/webm',64,id(120));
    raise exception 'Reserve without consent'; exception when insufficient_privilege then null; end;
end $$;
select claim(14,114,'aal2');
do $$ declare setup jsonb;
begin
  begin perform mirona_api.video_record_verified_consent(id(1),id(22),'stale');
    raise exception 'Permission recorded for a stale policy'; exception when invalid_parameter_value then null; end;
  perform mirona_api.video_record_verified_consent(id(1),id(22),'1');
  setup:=mirona_api.video_admin_setup_status(id(1),id(22));
  if setup->>'version' is distinct from '1' or setup->>'current_permission' is distinct from 'true'
    or setup->>'drive_ready' is distinct from 'true' then raise exception 'Wrong video setup status'; end if;
end $$;
select claim(12,112);
do $$ declare a uuid:=current_setting('video_test.assignment')::uuid; s uuid;
begin
  begin perform mirona_api.video_reserve(id(1),a,'upload','video/mp4',1048577,id(120));
    raise exception 'Size policy ignored'; exception when insufficient_privilege then null; end;
  s:=mirona_api.video_reserve(id(1),a,'camera','video/webm',64,id(120));
  if s is distinct from mirona_api.video_reserve(id(1),a,'camera','video/webm',64,id(120))
    or not mirona_api.video_access(id(1),s,'upload',id(120)) or mirona_api.video_access(id(1),s,'upload',id(121))
    then raise exception 'Reservation scope or idempotency'; end if;
  begin perform mirona_api.video_reserve(id(1),a,'camera','video/webm',64,id(121));
    raise exception 'Duplicate reservation allowed'; exception when unique_violation then null; end;
  perform set_config('video_test.submission',s::text,true);
end $$;
select claim(12,115);
do $$ begin
  if mirona_api.video_student_assignment(id(1),id(43))->'submission'->>'id' is distinct from current_setting('video_test.submission')
    then raise exception 'Same student on another device cannot see status'; end if;
end $$;
select claim(13,113);
do $$ begin
  if mirona_api.video_student_assignment(id(1),id(43)) is not null or
    mirona_api.video_access(id(1),current_setting('video_test.submission')::uuid,'cancel')
    then raise exception 'Another student can view or cancel the upload'; end if;
end $$;
select claim(14,114,'aal2');
do $$ begin
  if jsonb_array_length(mirona_api.video_staff_list(id(1),id(31)))<>1 or
    mirona_api.video_access(id(1),current_setting('video_test.submission')::uuid,'delete')
    then raise exception 'Report-only admin scope'; end if;
end $$;
select mirona_api.video_set_policy(id(1),'2','Updated synthetic notice');
do $$ begin
  begin perform mirona_api.video_set_policy(id(1),'1','Synthetic notice'); raise exception 'Retired consent version restored';
    exception when invalid_parameter_value then null; end;
end $$;
select mirona_api.video_consent(id(1),id(22),false);
reset role;
do $$ begin
  if exists(select 1 from video_consents where org_id=id(1) and student_id=id(22) and granted)
    then raise exception 'Withdrawal left an older consent active'; end if;
end $$;
set local role authenticated;
select claim(12,112);
do $$ begin
  begin perform mirona_api.video_access(id(1),current_setting('video_test.submission')::uuid,'upload',id(120));
    raise exception 'Upload after withdrawal'; exception when insufficient_privilege then null; end;
end $$;
select claim(11,111);
select mirona_api.video_request_removal(id(1),current_setting('video_test.submission')::uuid,'delete');
do $$ begin
  if mirona_api.video_staff_list(id(1),id(31))->0->>'status' is distinct from 'delete_pending' or
    mirona_api.video_access(id(1),current_setting('video_test.submission')::uuid,'read')
    then raise exception 'Deletion should be retryable and hide content'; end if;
end $$;
rollback;
