-- Runs against a disposable database after 001_administration_foundation.sql.
begin;
set local search_path = mirona_v2, pg_catalog;

do $$
declare
  org_a uuid;
  org_b uuid;
  learner uuid;
  staff uuid;
  group_a uuid;
  group_b uuid;
  sample_lesson uuid;
  first_version uuid;
  second_version uuid;
  another_lesson uuid;
begin
  insert into organizations(slug, name) values ('synthetic-a', 'Synthetic A') returning id into org_a;
  insert into organizations(slug, name) values ('synthetic-b', 'Synthetic B') returning id into org_b;
  insert into profiles(org_id, display_name) values (org_a, 'Synthetic name') returning id into learner;
  insert into profiles(org_id, display_name) values (org_a, 'Synthetic name') returning id into staff;
  insert into students values (org_a, learner);
  insert into teachers values (org_a, staff);
  insert into classes(org_id, title, code) values (org_a, 'Group A', 'GROUP-A') returning id into group_a;
  insert into classes(org_id, title, code) values (org_b, 'Group B', 'GROUP-A') returning id into group_b;
  insert into enrollments(org_id, student_id, class_id, started_at) values (org_a, learner, group_a, now());
  begin
    insert into enrollments(org_id, student_id, class_id, started_at) values (org_a, learner, group_a, now());
    raise exception 'Open enrollment uniqueness was bypassed';
  exception when unique_violation then null;
  end;
  begin
    insert into teacher_class_assignments(org_id, teacher_id, class_id, started_at) values (org_a, staff, group_b, now());
    raise exception 'Cross-organization foreign key was bypassed';
  exception when foreign_key_violation then null;
  end;
  insert into lessons(org_id) values (org_a) returning id into sample_lesson;
  insert into lessons(org_id) values (org_a) returning id into another_lesson;
  insert into lesson_versions(org_id, lesson_id, version, status, title, summary, created_by)
    values (org_a, sample_lesson, 1, 'published', 'V1', 'Synthetic', staff) returning id into first_version;
  insert into lesson_versions(org_id, lesson_id, version, status, title, summary, created_by)
    values (org_a, sample_lesson, 2, 'draft', 'V2', 'Synthetic', staff) returning id into second_version;
  update lessons set live_version_id = first_version where org_id = org_a and id = sample_lesson;
  begin
    update lessons set live_version_id = first_version where org_id = org_a and id = another_lesson;
    raise exception 'Cross-lesson publication pointer was bypassed';
  exception when foreign_key_violation then null;
  end;
  begin
    update lesson_versions set status = 'published' where org_id = org_a and id = second_version;
    raise exception 'Live version uniqueness was bypassed';
  exception when unique_violation then null;
  end;
  update lesson_versions set status = 'archived' where org_id = org_a and id = first_version;
  update lesson_versions set status = 'published' where org_id = org_a and id = second_version;
  update lessons set live_version_id = second_version where org_id = org_a and id = sample_lesson;
  if not exists (select 1 from lesson_versions where org_id = org_a and id = first_version and status = 'archived') then
    raise exception 'The previous version was not preserved';
  end if;
  if exists (select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'mirona_v2' and c.relkind = 'r' and not c.relrowsecurity) then
    raise exception 'Expected RLS to be enabled on the proposal tables';
  end if;
end $$;

rollback;
