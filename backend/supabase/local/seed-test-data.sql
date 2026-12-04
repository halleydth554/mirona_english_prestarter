\set ON_ERROR_STOP on
begin;
do $$
begin
  if not exists(select 1 from mirona_v2.environment where singleton and name='local') then
    raise exception 'Local fixture requires the local marker';
  end if;
end $$;
set local search_path=mirona_v2,pg_catalog;
insert into organizations(id,slug,name,public_catalog)
values('60000000-0000-4000-8000-000000000001','mirona-local-test','Mirona synthetic local school',true)
on conflict(id) do nothing;
do $$
begin
  if not exists(select 1 from organizations where id='60000000-0000-4000-8000-000000000001' and slug='mirona-local-test') then
    raise exception 'Local fixture organization differs';
  end if;
end $$;

insert into profiles(org_id,id,auth_subject,display_name,admin_enabled) values
  ('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000010',:'teacher_subject','Synthetic Teacher',false),
  ('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000011',:'admin_subject','Synthetic Admin',false)
on conflict(org_id,id) do nothing;
insert into teachers(org_id,id) values('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000010') on conflict do nothing;
insert into user_roles(org_id,profile_id,role) values
  ('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000010','teacher'),
  ('60000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000011','admin')
on conflict do nothing;
insert into staff_permissions(org_id,profile_id,permission,granted_by)
select org_id,id,p,id from profiles cross join unnest(array[
  'accounts:manage','roster:read','roster:write','content:read','content:edit','content:review','content:publish',
  'reports:read','reports:export','audit:read','files:read','roles:manage'
]) as p where org_id='60000000-0000-4000-8000-000000000001' and id='60000000-0000-4000-8000-000000000011'
on conflict do nothing;
commit;

\set beta_org '60000000-0000-4000-8000-000000000001'
\set expected_environment 'local'
\ir provision-beta-roster.sql

begin;
set local search_path=mirona_v2,pg_catalog;
do $$
declare
  school constant uuid:='60000000-0000-4000-8000-000000000001';
  staff constant uuid:='60000000-0000-4000-8000-000000000010';
  administrator constant uuid:='60000000-0000-4000-8000-000000000011';
  curriculum constant uuid:='60000000-0000-4000-8000-000000000020';
  course constant uuid:='60000000-0000-4000-8000-000000000021';
  unit constant uuid:='60000000-0000-4000-8000-000000000022';
  draft constant uuid:='60000000-0000-4000-8000-000000000501';
  group_id uuid; source record; lesson uuid; version uuid; item uuid; item_version uuid; question uuid; question_version uuid;
begin
  select id into strict group_id from classes where org_id=school and code='G101' and status='active';
  update classes set public_student_login=true where org_id=school and id=group_id;
  insert into classes(org_id,id,title,code) values(school,'60000000-0000-4000-8000-000000000002','Synthetic other class','OUTSIDE')
    on conflict do nothing;
  if not exists(select 1 from teacher_class_assignments where org_id=school and teacher_id=staff and class_id=group_id and ended_at is null)
    then insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(school,staff,group_id,now()); end if;
  insert into curricula(org_id,id,slug,title,display_order) values(school,curriculum,'local-test','Synthetic curriculum',1) on conflict do nothing;
  insert into courses(org_id,id,curriculum_id,slug,title,display_order) values(school,course,curriculum,'course','Synthetic course',1) on conflict do nothing;
  insert into units(org_id,id,course_id,slug,title,display_order) values(school,unit,course,'worlds','Synthetic worlds',1) on conflict do nothing;
  for source in select * from (values
    (1,'alphabet-island','Alphabet Island','A is for apple'),
    (2,'number-express','Number Express','One, two, three'),
    (3,'little-artist-studio','Little Artist Studio','This is red')
  ) as fixture(n,slug,title,reading)
  loop
    lesson:=('60000000-0000-4000-8000-00000000010'||source.n)::uuid;
    version:=('60000000-0000-4000-8000-00000000020'||source.n)::uuid;
    item:=('60000000-0000-4000-8000-00000000030'||source.n)::uuid;
    item_version:=('60000000-0000-4000-8000-00000000031'||source.n)::uuid;
    question:=('60000000-0000-4000-8000-00000000040'||source.n)::uuid;
    question_version:=('60000000-0000-4000-8000-00000000041'||source.n)::uuid;
    insert into lessons(org_id,id) values(school,lesson) on conflict do nothing;
    insert into lesson_placements values(school,unit,source.slug,lesson,source.n) on conflict do nothing;
    insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by)
      values(school,version,lesson,1,'published',source.title,'Synthetic local test lesson',administrator) on conflict do nothing;
    update lessons set live_version_id=version where org_id=school and id=lesson and live_version_id is null;
    insert into beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by,student_release)
      values(school,version,source.n,administrator,true) on conflict do nothing;
    insert into learning_items(org_id,id,kind,locale,stable_key) values(school,item,'vocabulary','en-US',source.slug) on conflict do nothing;
    insert into learning_item_versions(org_id,id,item_id,version,status,content)
      values(school,item_version,item,1,'published',jsonb_build_object('text',source.reading)) on conflict do nothing;
    insert into lesson_learning_items values(school,version,item_version) on conflict do nothing;
    insert into activities(org_id,lesson_version_id,activity_key,registry_key,display_order)
      values(school,version,'local-choice','choice',1) on conflict do nothing;
    insert into questions(org_id,id,external_key) values(school,question,source.slug||'-verified') on conflict do nothing;
    insert into question_versions(org_id,id,question_id,version,status,registry_key,skill_key,difficulty,payload) values
      (school,question_version,question,1,'published','choice','reading','starter',
       '{"prompt":"Choose A","correctOption":"a","options":[{"id":"a","label":"A"},{"id":"b","label":"B"}]}')
      on conflict do nothing;
    insert into lesson_questions values(school,version,question_version) on conflict do nothing;
    question:=('60000000-0000-4000-8000-00000000042'||source.n)::uuid;
    question_version:=('60000000-0000-4000-8000-00000000043'||source.n)::uuid;
    insert into questions(org_id,id,external_key) values(school,question,source.slug||'-draft-builder') on conflict do nothing;
    insert into question_versions(org_id,id,question_id,version,status,registry_key,skill_key,difficulty,payload)
      values(school,question_version,question,1,'published','matching-pairs','reading','starter',
        jsonb_build_object('contentKey',source.slug||'-builder'))
      on conflict do nothing;
    insert into lesson_questions values(school,version,question_version) on conflict do nothing;
    insert into beta_reviewed_exercises values(school,version,'matching-pairs') on conflict do nothing;
  end loop;
  insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by)
    values(school,draft,'60000000-0000-4000-8000-000000000101',2,'draft','Synthetic private draft','Private test',administrator)
    on conflict do nothing;
end $$;
commit;
