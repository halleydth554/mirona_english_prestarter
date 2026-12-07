\set ON_ERROR_STOP on
begin;
create schema admin_class_test;
grant usage on schema admin_class_test to authenticated;
create function admin_class_test.id(n int) returns uuid language sql immutable
as $$ select lpad(to_hex(n), 32, '0')::uuid $$;
set local search_path = mirona_v2, admin_class_test, pg_catalog;

insert into environment(name) values ('staging');
insert into organizations(id, slug, name, public_catalog)
values (id(1), 'test-school', 'Synthetic school', true), (id(2), 'other-school', 'Synthetic second school', true);
insert into auth.users(id, email) values (id(10), 'admin@example.test'), (id(12), 'learner@students.mirona.invalid');
insert into auth.sessions(id, user_id, created_at) values (id(11), id(10), now());
insert into profiles(org_id, id, auth_subject, display_name, admin_enabled)
values (id(1), id(20), id(10), 'Synthetic admin', true),
  (id(1), id(21), null, 'Synthetic learner', false),
  (id(2), id(22), null, 'Synthetic other teacher', false),
  (id(1), id(23), null, 'Synthetic privileged teacher', false);
insert into user_roles(org_id, profile_id, role)
values (id(1), id(20), 'admin'), (id(1), id(21), 'student'), (id(1), id(23), 'admin');
insert into staff_permissions(org_id, profile_id, permission, granted_by)
values (id(1), id(20), 'roster:write', id(20)), (id(1), id(20), 'roster:read', id(20)),
  (id(1), id(20), 'accounts:manage', id(20));
insert into students(org_id, id) values (id(1), id(21));
insert into teachers(org_id, id) values (id(2), id(22)), (id(1), id(23));
insert into beta_student_details(org_id, student_id, student_code) values (id(1), id(21), 'TEST-01');
insert into classes(org_id, id, title, code) values (id(1), id(30), 'Synthetic existing class', 'A');
insert into enrollments(org_id, id, student_id, class_id, started_at) values (id(1), id(31), id(21), id(30), now());

set local role authenticated;
do $$
declare new_class uuid; new_teacher uuid; replacement uuid; assignment uuid; device uuid;
begin
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', id(10), 'session_id', id(11), 'aal', 'aal1', 'exp', extract(epoch from now()) + 900
  )::text, true);
  begin
    perform mirona_api.create_class(id(1), 'Synthetic class', 'B');
    raise exception 'AAL1 may create a class';
  exception when insufficient_privilege then null;
  end;
  begin
    perform mirona_api.remove_student_from_class(id(1),id(30),id(31));
    raise exception 'AAL1 removed a learner from a class';
  exception when insufficient_privilege then null;
  end;
  begin
    perform mirona_api.create_teacher_profile(id(1), 'Synthetic teacher');
    raise exception 'AAL1 may create a teacher';
  exception when insufficient_privilege then null;
  end;
  begin
    perform mirona_api.class_teacher_assignments(id(1), id(30));
    raise exception 'AAL1 may read teacher assignments';
  exception when insufficient_privilege then null;
  end;
  begin
    perform mirona_api.change_teacher_assignment(id(1), id(30), id(99));
    raise exception 'AAL1 may change teacher assignments';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', id(10), 'session_id', id(11), 'aal', 'aal2', 'exp', extract(epoch from now()) + 900
  )::text, true);
  begin
    perform mirona_api.create_class(id(2), 'Synthetic class', 'B');
    raise exception 'Cross-organization create succeeded';
  exception when insufficient_privilege then null;
  end;
  new_class := mirona_api.create_class(id(1), ' Synthetic class ', 'b');
  if not exists (select 1 from classes where id = new_class and title = 'Synthetic class' and code = 'B' and not public_student_login) then
    raise exception 'New class is missing, unnormalized or public';
  end if;
  begin
    perform mirona_api.set_class_public_practice(id(1), new_class, true);
    raise exception 'Unprepared class can be made public';
  exception when invalid_parameter_value then null;
  end;
  new_teacher := mirona_api.create_teacher_profile(id(1), 'Synthetic teacher');
  if (select array_agg(profile_id) from mirona_api.account_connection_profiles(id(1), 'teacher')) is distinct from array[new_teacher]
    or (select roster_code from mirona_api.account_connection_profiles(id(1), 'student') where profile_id = id(21)) is distinct from 'TEST-01'
  then raise exception 'Unconnected profile selection is incorrect'; end if;
  perform mirona_api.bind_account(id(1), id(21), id(12), 'student');
  if exists (select 1 from mirona_api.account_connection_profiles(id(1), 'student')) then
    raise exception 'Reconnected learner is still offered for provisioning';
  end if;
  perform mirona_api.assign_teacher(id(1), new_teacher, new_class);
  select assignment_id into strict assignment
  from mirona_api.class_teacher_assignments(id(1), new_class) where teacher_id = new_teacher;
  begin
    perform mirona_api.change_teacher_assignment(id(1), id(30), assignment);
    raise exception 'Assignment from a different class was modified';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform mirona_api.change_teacher_assignment(id(1), new_class, assignment, id(22));
    raise exception 'Teacher from a different organization was assigned';
  exception when invalid_parameter_value then null;
  end;
  if not exists (select 1 from mirona_api.class_teacher_assignments(id(1), new_class) where assignment_id = assignment) then
    raise exception 'Failed replacement removed the original teacher';
  end if;
  replacement := mirona_api.create_teacher_profile(id(1), 'Synthetic replacement');
  perform mirona_api.change_teacher_assignment(id(1), new_class, assignment, replacement);
  if not exists (select 1 from teacher_class_assignments where id = assignment and ended_at is not null) then
    raise exception 'Replacement did not retain the prior assignment';
  end if;
  select assignment_id into strict assignment
  from mirona_api.class_teacher_assignments(id(1), new_class) where teacher_id = replacement;
  perform mirona_api.change_teacher_assignment(id(1), new_class, assignment);
  if exists (select 1 from mirona_api.class_teacher_assignments(id(1), new_class)) then
    raise exception 'Removed teacher assignment is still active';
  end if;
  perform mirona_api.set_class_public_practice(id(1), id(30), true);
  if jsonb_array_length(mirona_api.student_login_classes()) <> 1 then raise exception 'Class was not listed'; end if;
  perform mirona_api.set_class_public_practice(id(1), id(30), false);
  if jsonb_array_length(mirona_api.student_login_classes()) <> 0 then raise exception 'Class was not hidden'; end if;
  device:=(mirona_api.issue_student_device(id(1),id(31))->>'id')::uuid;
  begin
    perform mirona_api.remove_student_from_class(id(1),new_class,id(31));
    raise exception 'Removed an enrollment for a different class';
  exception when invalid_parameter_value then null; end;
  perform mirona_api.remove_student_from_class(id(1),id(30),id(31));
  if mirona_api.beta_roster(id(1),id(30)) <> '[]'::jsonb
    then raise exception 'Removed learner is still in the class roster'; end if;
  begin
    perform mirona_api.remove_student_from_class(id(1),id(30),id(31));
    raise exception 'An ended enrollment could be removed twice';
  exception when serialization_failure then null; end;
  perform set_config('admin_class_test.revoked_device',device::text,true);
end $$;
reset role;
do $$ begin
  if not exists(select 1 from enrollments where id=id(31) and ended_at is not null)
    or not exists(select 1 from profiles where id=id(21) and auth_subject=id(12) and status='active')
    then raise exception 'Learner removal did not preserve the enrollment history and account'; end if;
  if not exists(select 1 from student_devices where id=current_setting('admin_class_test.revoked_device')::uuid and revoked_at is not null)
    then raise exception 'Device retained access after removal'; end if;
end $$;
rollback;
