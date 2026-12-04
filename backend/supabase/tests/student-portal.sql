\set ON_ERROR_STOP on
begin;
insert into mirona_v2.environment(name) values('local');
create schema portal_test;
grant usage on schema portal_test to anon,authenticated,service_role;
create function portal_test.id(n int) returns uuid language sql immutable as $$ select lpad(to_hex(n),32,'0')::uuid $$;
set local search_path=mirona_v2,portal_test,pg_catalog;
insert into organizations(id,slug,name,public_catalog) values(id(1),'portal-test','Synthetic',true);
insert into auth.users(id,email) values(id(11),'fixture-a@students.mirona.invalid'),(id(12),'fixture-b@students.mirona.invalid'),
  (id(13),'staff-a@example.test'),(id(14),'staff-b@example.test');
insert into auth.sessions(id,user_id,created_at) values(id(113),id(13),now()),(id(114),id(14),now());
insert into profiles(org_id,id,auth_subject,display_name) values(id(1),id(21),id(11),U&'L\00EA An'),
  (id(1),id(22),id(12),'Fixture B'),(id(1),id(23),id(13),'Teacher A'),(id(1),id(24),id(14),'Teacher B');
insert into user_roles(org_id,profile_id,role) values(id(1),id(21),'student'),(id(1),id(22),'student'),
  (id(1),id(23),'teacher'),(id(1),id(24),'teacher');
insert into students values(id(1),id(21)),(id(1),id(22));
insert into teachers values(id(1),id(23)),(id(1),id(24));
insert into classes(org_id,id,title,code,public_student_login) values(id(1),id(31),'Public class','A',true),(id(1),id(32),'Hidden class','B',false);
insert into enrollments(org_id,id,student_id,class_id,started_at) values
  (id(1),id(41),id(21),id(31),now()-interval '1 day'),(id(1),id(42),id(22),id(31),now()-interval '1 day');
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values
  (id(1),id(23),id(31),now()-interval '1 day'),(id(1),id(24),id(32),now()-interval '1 day');
insert into beta_student_details(org_id,student_id,student_code) values(id(1),id(21),'TEST-01'),(id(1),id(22),'TEST-02');
create function portal_test.claims(u int,s int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',portal_test.id(u),'session_id',portal_test.id(s),
    'aal','aal1','exp',extract(epoch from now())::integer+900)::text,true)::text
$$;

do $$ begin
  if resolve_student_name(id(31),U&'  LE\0302\00A0\0009AN ') is distinct from id(21)
    or resolve_student_name(id(32),U&'L\00EA An') is not null
    or resolve_student_name(id(31),'Le Anne') is not null then raise exception 'Normalized lookup'; end if;
  update profiles set display_name=U&'L\00EA An' where id=id(22);
  if resolve_student_name(id(31),U&'L\00EA An') is not null then raise exception 'Ambiguous lookup'; end if;
  update profiles set status='inactive' where id=id(21);
  update enrollments set ended_at=now() where id=id(42);
  if resolve_student_name(id(31),U&'L\00EA An') is not null then raise exception 'Inactive records'; end if;
  update profiles set status='active' where id=id(21);
end $$;
insert into auth.sessions(id,user_id,created_at) values(id(110),id(11),now());
update classes set public_student_login=false where id=id(31);
insert into student_access(org_id,student_id,locator,digest,expires_at,consumed_at,allowed_session_id)
  values(id(1),id(21),'000000000001',sha256('retired-access'::bytea),now()+interval '1 hour',now(),id(110));
set local role authenticated;
select claims(11,110);
do $$ begin
  if mirona_v2.actor(id(1)) is not null or to_regprocedure('mirona_api.issue_student_access(uuid,uuid)') is not null
    then raise exception 'Retired sign-in could still authorize access'; end if;
end $$;
reset role;
delete from student_access where locator='000000000001';
update classes set public_student_login=true where id=id(31);
set local role anon;
do $$ begin
  if jsonb_array_length(mirona_api.student_login_classes())<>1 or
    mirona_api.student_login_classes()->0->>'title'<>'Public class' then raise exception 'Public class scope'; end if;
  if has_function_privilege(current_user,'mirona_api.identify_student(uuid,text)','execute') or
    has_table_privilege(current_user,'mirona_v2.students','select') then raise exception 'Anonymous private privileges'; end if;
end $$;
reset role;
set local role service_role;
do $$ begin
  if mirona_api.identify_student(id(31),U&'L\00EA An') is distinct from true or
    mirona_api.identify_student(id(32),'Unknown fixture') is distinct from true
      then raise exception 'Identification exposed a different response'; end if;
end $$;
reset role;
set local role authenticated;
select claims(14,114);
do $$ begin
  begin perform mirona_api.issue_student_device(id(1),id(41)); raise exception 'Unassigned teacher was allowed';
    exception when insufficient_privilege then null; end;
end $$;
select claims(13,113);
select mirona_api.issue_student_device(id(1),id(41)) as issued \gset
select set_config('portal_test.link', :'issued', true) as saved_link \gset
select set_config('portal_test.expired', mirona_api.issue_student_device(id(1),id(41))::text, true) as saved_expired \gset
select set_config('portal_test.revoked', mirona_api.issue_student_device(id(1),id(41))::text, true) as saved_revoked \gset
select mirona_api.revoke_student_device(id(1),id(41),(current_setting('portal_test.revoked')::jsonb->>'id')::uuid);
reset role;
update student_devices set link_expires_at=now()-interval '1 second'
  where id=(current_setting('portal_test.expired')::jsonb->>'id')::uuid;
insert into auth.sessions(id,user_id,created_at) values(id(111),id(11),clock_timestamp());
set local role authenticated;
select claims(11,111);
do $$ begin
  if exists(select 1 from students) or mirona_api.student_portal_session() is not null
    then raise exception 'Student Auth without device was allowed'; end if;
end $$;
reset role;
set local role service_role;
do $$
declare issued jsonb:=current_setting('portal_test.link')::jsonb;
  expired jsonb:=current_setting('portal_test.expired')::jsonb;
  revoked jsonb:=current_setting('portal_test.revoked')::jsonb;
  result jsonb;
begin
  if mirona_api.consume_student_device(expired->>'token') is not null
    or mirona_api.consume_student_device(revoked->>'token') is not null
    or mirona_api.consume_student_device(repeat('0',64)) is not null then raise exception 'Unusable link'; end if;
  result:=mirona_api.consume_student_device(issued->>'token');
  if result->>'id' is distinct from issued->>'id' or mirona_api.consume_student_device(issued->>'token') is not null
    then raise exception 'Single use'; end if;
  if mirona_api.activate_student_device((issued->>'id')::uuid,id(111))
    then raise exception 'Session issued before link exchange'; end if;
end $$;
reset role;
insert into auth.sessions(id,user_id,created_at) values(id(115),id(11),clock_timestamp()),(id(116),id(12),clock_timestamp());
set local role service_role;
do $$
declare device uuid:=(current_setting('portal_test.link')::jsonb->>'id')::uuid;
begin
  if mirona_api.activate_student_device(device,id(116))
    or not mirona_api.activate_student_device(device,id(115))
    or mirona_api.activate_student_device(device,id(115)) then raise exception 'Scoped device activation'; end if;
end $$;
reset role;
set local role authenticated;
select claims(11,115);
do $$ begin
  if mirona_api.student_portal_session()->>'status' is distinct from 'active'
    or (select count(*) from students)<>1 or exists(select 1 from students where id=id(22))
    then raise exception 'Trusted student scope'; end if;
  if (mirona_api.student_portal_session()->>'expires_at')::timestamptz
    not between now()+interval '120 days' and clock_timestamp()+interval '120 days'
    then raise exception 'Trusted device lifetime must be 120 days'; end if;
  begin perform mirona_api.student_account_settings(id(1),id(41),'Fixture',true);
    raise exception 'Student could change account'; exception when insufficient_privilege then null; end;
end $$;
reset role;
update student_devices set session_expires_at=now()-interval '1 second' where session_id=id(115);
set local role authenticated;
do $$ begin
  if mirona_api.student_portal_session()->>'status' is distinct from 'expired' or exists(select 1 from students)
    then raise exception 'Expired session had private access'; end if;
end $$;
reset role;
update student_devices set session_expires_at=now()+interval '1 hour' where session_id=id(115);
update enrollments set ended_at=now() where id=id(41);
set local role authenticated;
do $$ begin
  if mirona_api.student_portal_session()->>'status' is distinct from 'revoked' or exists(select 1 from students)
    then raise exception 'Ended enrollment kept private access'; end if;
end $$;
reset role;
rollback;
