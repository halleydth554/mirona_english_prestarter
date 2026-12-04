begin;
insert into mirona_v2.environment(name) values ('local');
create schema test_beta;
grant usage on schema test_beta to authenticated,anon;
create function test_beta.id(n integer) returns uuid language sql immutable
as $$select lpad(to_hex(n),32,'0')::uuid$$;
create function test_beta.claim(n int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',test_beta.id(n),'session_id',test_beta.id(n+100),
    'aal','aal1','exp',extract(epoch from now())::integer+900)::text,true)
$$;
set local search_path = mirona_v2,test_beta,pg_catalog;
insert into organizations(id,slug,name) values(id(1),'beta-test','Beta test school');
insert into auth.users(id,email) values(id(11),'beta@example.test'),(id(12),'student@students.mirona.invalid');
insert into auth.sessions(id,user_id,created_at) values(id(111),id(11),now()),(id(112),id(12),now());
insert into profiles(org_id,id,display_name,auth_subject) values(id(1),id(21),'Teacher',id(11)),(id(1),id(22),'Learner',id(12));
insert into user_roles(org_id,profile_id,role) values(id(1),id(21),'teacher'),(id(1),id(22),'student');
insert into teachers values(id(1),id(21));
insert into students values(id(1),id(22));
insert into student_access(org_id,student_id,locator,digest,expires_at,consumed_at,allowed_session_id)
  values(id(1),id(22),'000000000012',sha256('fixture'::bytea),now()+interval '1 hour',now(),id(112));
insert into classes(org_id,id,title,code) values(id(1),id(31),'In scope','IN'),(id(1),id(32),'Other class','OTHER');
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(id(1),id(21),id(31),now());
insert into enrollments(org_id,student_id,class_id,started_at) values(id(1),id(22),id(31),now());
insert into curricula(org_id,id,slug,title,display_order) values(id(1),id(40),'test','Test',1);
insert into courses(org_id,id,curriculum_id,slug,title,display_order) values(id(1),id(41),id(40),'course','Course',1);
insert into units(org_id,id,course_id,slug,title,display_order) values(id(1),id(42),id(41),'unit','Unit',1);
insert into lessons(org_id,id) values(id(1),id(43)),(id(1),id(44));
insert into lesson_placements values(id(1),id(42),'alphabet-island',id(43),1),(id(1),id(42),'number-express',id(44),2);
insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by) values
  (id(1),id(45),id(43),1,'published','Test published','Summary',id(21)),(id(1),id(46),id(44),1,'draft','Test draft','Summary',id(21));
update lessons set live_version_id=id(45) where id=id(43);
insert into beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by) values
  (id(1),id(45),1,id(21)),(id(1),id(46),2,id(21));
insert into beta_reviewed_exercises values(id(1),id(45),'matching-pairs'),(id(1),id(45),'listen-and-choose');
insert into questions(org_id,id,external_key) values(id(1),id(50),'one'),(id(1),id(51),'two'),(id(1),id(52),'three');
insert into question_versions(org_id,id,question_id,version,status,registry_key,skill_key,difficulty,payload) values
  (id(1),id(53),id(50),1,'published','matching-pairs','reading','starter','{"contentKey":"one"}'),
  (id(1),id(54),id(51),1,'published','matching-pairs','reading','starter','{"contentKey":"one"}'),
  (id(1),id(55),id(52),1,'published','listen-and-choose','listening','starter','{"contentKey":"three","audio":{"required":true,"id":"voice"}}');
insert into lesson_questions values(id(1),id(45),id(53)),(id(1),id(45),id(54)),(id(1),id(45),id(55));
set local role anon;
do $$begin
  begin perform mirona_api.beta_worlds(id(1)); raise exception 'Guest Beta access'; exception when insufficient_privilege then null; end;
end$$;
reset role;
set local role authenticated;
select test_beta.claim(12);
do $$begin
  if mirona_api.beta_student_home(id(1))->>'class_name' <> 'In scope' then raise exception 'Wrong enrollment'; end if;
  if jsonb_array_length(mirona_api.beta_worlds(id(1))) <> 1 then raise exception 'Draft exposed'; end if;
  begin perform mirona_api.beta_roster(id(1),id(31)); raise exception 'Student read roster'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.beta_explore(id(1),id(46)); raise exception 'Student read draft'; exception when insufficient_privilege then null; end;
  begin perform mirona_api.beta_save_assignment(id(1),id(31),id(45),0,'[]',false);
    raise exception 'Student changed assignment'; exception when insufficient_privilege then null; end;
end$$;
select test_beta.claim(11);
do $$
declare learner uuid;
begin
  if (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->'available') <> '{"matching-pairs":1}'::jsonb
    then raise exception 'Duplicate or unapproved listening included'; end if;
  begin perform mirona_api.beta_save_assignment(id(1),id(31),id(45),0,'[{"exercise":"matching-pairs","count":1}]',true);
    raise exception 'Publishing unlocked'; exception when insufficient_privilege then null; end;
  if mirona_api.beta_save_assignment(id(1),id(31),id(45),0,'[{"exercise":"matching-pairs","count":1}]',false) <> 1
    then raise exception 'Draft revision not saved'; end if;
  begin perform mirona_api.beta_save_assignment(id(1),id(31),id(45),0,'[{"exercise":"matching-pairs","count":1}]',false);
    raise exception 'Stale parent accepted'; exception when serialization_failure then null; end;
  begin perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,'[{"exercise":"listen-and-choose","count":1}]',false);
    raise exception 'Unavailable exercise accepted'; exception when invalid_parameter_value then null; end;
  begin perform mirona_api.beta_results(id(1),id(32)); raise exception 'Other class results'; exception when insufficient_privilege then null; end;
  learner := mirona_api.beta_add_student(id(1),id(31),'Same name','TEST-08');
  perform mirona_api.beta_rename_student(id(1),learner,'Edited name');
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_roster(id(1),id(31))) r
    where r->>'id'=learner::text and r->>'display_name'='Edited name' and r->>'status'='inactive')
    then raise exception 'Roster identity changed'; end if;
  begin perform mirona_api.beta_add_student(id(1),id(31),'Another learner','TEST-08');
    raise exception 'Duplicate roster code'; exception when unique_violation then null; end;
end $$;
reset role;
rollback;
