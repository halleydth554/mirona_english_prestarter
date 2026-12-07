begin;
insert into mirona_v2.environment(name) values ('staging');
create schema assignment_bank_test;
grant usage on schema assignment_bank_test to authenticated,anon;
create function assignment_bank_test.id(n integer) returns uuid language sql immutable
as $$select lpad(to_hex(n),32,'0')::uuid$$;
create function assignment_bank_test.claim(n int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',assignment_bank_test.id(n),'session_id',assignment_bank_test.id(n+100),
    'aal','aal1','exp',extract(epoch from now())::integer+900)::text,true)
$$;
set local search_path = mirona_v2,assignment_bank_test,pg_catalog;
insert into organizations(id,slug,name) values(id(1),'beta-test','Beta test school');
insert into auth.users(id,email) values(id(11),'beta@example.test'),(id(13),'admin@example.test');
insert into auth.sessions(id,user_id,created_at) values(id(111),id(11),now()),(id(113),id(13),now());
insert into profiles(org_id,id,display_name,auth_subject) values(id(1),id(21),'Teacher',id(11));
insert into user_roles(org_id,profile_id,role) values(id(1),id(21),'teacher');
insert into profiles(org_id,id,display_name,auth_subject,admin_enabled) values(id(1),id(23),'Reviewer',id(13),true);
insert into user_roles(org_id,profile_id,role) values(id(1),id(23),'admin');
insert into staff_permissions(org_id,profile_id,permission,granted_by)
  select id(1),id(23),permission,id(23) from unnest(array['content:read','content:edit','content:review','content:publish']) permission;
insert into teachers values(id(1),id(21));
insert into classes(org_id,id,title,code) values(id(1),id(31),'In scope','IN'),(id(1),id(32),'Other class','OTHER');
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(id(1),id(21),id(31),now());
insert into curricula(org_id,id,slug,title,display_order) values(id(1),id(40),'test','Test',1);
insert into courses(org_id,id,curriculum_id,slug,title,display_order) values(id(1),id(41),id(40),'course','Course',1);
insert into units(org_id,id,course_id,slug,title,display_order) values(id(1),id(42),id(41),'unit','Unit',1);
insert into lessons(org_id,id) values(id(1),id(43)),(id(1),id(44));
insert into lesson_placements values(id(1),id(42),'alphabet-island',id(43),1),(id(1),id(42),'number-express',id(44),2);
insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by) values
  (id(1),id(45),id(43),1,'published','Test published','Summary',id(21)),(id(1),id(46),id(44),1,'draft','Test draft','Summary',id(21));
insert into lesson_versions(org_id,id,lesson_id,version,status,title,summary,created_by)
  values(id(1),id(47),id(43),2,'archived','Never released','Summary',id(21)),
    (id(1),id(48),id(43),3,'archived','Older release','Summary',id(21));
update lessons set live_version_id=id(45) where id=id(43);
insert into activities(org_id,lesson_version_id,activity_key,registry_key,display_order) values
  (id(1),id(45),'explore','explore',1),(id(1),id(47),'explore','explore',1),(id(1),id(48),'explore','explore',1);
-- Version 45 came from an older import without an initial publication event.
insert into lesson_publications(org_id,lesson_version_id,action,actor_id)
  values(id(1),id(48),'published',id(23));
insert into beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by,student_release) values
  (id(1),id(45),1,id(21),true),(id(1),id(46),2,id(21),false);
insert into questions(org_id,id,external_key) values(id(1),id(80),'release-test'),(id(1),id(81),'local-only-test');
insert into question_versions(org_id,id,question_id,version,status,registry_key,skill_key,difficulty,payload)
  values(id(1),id(80),id(80),1,'published','balloon-pop','recognition','practice',jsonb_build_object(
    'contract','released-bank-single-choice-v1','targetVersion',id(45),'contentKey','release-test',
    'prompt',jsonb_build_object('instruction','Choose the balloon'),
    'options','[{"id":"a","label":"Red","paint":{"color":"red","mark":"balloon"}},{"id":"b","label":"Blue"}]'::jsonb,
    'correctOption','a','visual','{"kind":"scene","items":[]}'::jsonb)),
  (id(1),id(81),id(81),1,'published','balloon-pop','recognition','practice',jsonb_build_object(
    'contract','local-single-choice-v1','contentKey','local-only-test','prompt',jsonb_build_object('instruction','Choose a balloon'),
    'options','[{"id":"a","label":"Red"},{"id":"b","label":"Blue"}]'::jsonb,'correctOption','a'));
insert into lesson_questions values(id(1),id(45),id(80)),(id(1),id(45),id(81));
insert into beta_reviewed_exercises values(id(1),id(45),'balloon-pop');
set local role authenticated;
select assignment_bank_test.claim(11);
do $$
declare question uuid; released jsonb;
begin
  begin
    perform mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three','Four'],1);
    raise exception 'Teacher added a bank question';
  exception when insufficient_privilege then null; end;
  perform assignment_bank_test.claim(13);
  begin
    perform mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three','Four'],1);
    raise exception 'AAL1 admin added a question';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  begin
    perform mirona_api.release_lesson(id(1),id(48),'republish');
    raise exception 'Restoring an archived lesson replaced the active version';
  exception when invalid_parameter_value then null; end;
  perform mirona_api.release_lesson(id(1),id(45),'archive');
  if (select republish_status from mirona_api.lesson_republish_status(id(1),array[id(45)]) where version_id=id(45))
    is distinct from 'available' then raise exception 'The archive event did not establish release history'; end if;
  if (select republish_status from mirona_api.lesson_republish_status(id(1),array[id(47)]) where version_id=id(47))
    is distinct from 'no_release_history' then raise exception 'Unverified archive shows an enabled republish action'; end if;
  begin
    perform mirona_api.release_lesson(id(1),id(47),'republish');
    raise exception 'An archived version with no approval history was published';
  exception when invalid_parameter_value then null; end;
  perform assignment_bank_test.claim(13);
  begin
    perform mirona_api.release_lesson(id(1),id(45),'republish');
    raise exception 'Admin without AAL2 restored a version';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  perform mirona_api.release_lesson(id(1),id(45),'republish');
  if not exists(select 1 from mirona_api.beta_worlds(id(1)) items where items @> jsonb_build_array(jsonb_build_object('version_id',id(45)))) then
    raise exception 'Republished version is missing from the staff catalog'; end if;
  begin
    perform mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three',' one '],1);
    raise exception 'Duplicate answer choices accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform mirona_api.submit_assignment_question(id(1),id(46),'Prompt',array['One','Two','Three','Four'],1);
    raise exception 'Unpublished lesson accepted';
  exception when invalid_parameter_value then null; end;
  question := mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three','Four'],1);
  perform assignment_bank_test.claim(11);
  released:=mirona_api.assignment_bank_questions(id(1),id(31),id(45),'balloon-pop');
  if jsonb_array_length(released)<>1 or released#>>'{0,options,0,paint,mark}' is distinct from 'balloon'
    or released#>>'{0,visual,kind}' is distinct from 'scene' or released::text like '%correctOption%' then
    raise exception 'Hosted bank omitted approved visuals or exposed local material or answers'; end if;
  if mirona_api.beta_assignment_editor(id(1),id(31),id(45))->'available' ? 'choice' then
    raise exception 'Question became eligible before review';
  end if;
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  perform mirona_api.publish_assignment_question(id(1),question);
  perform assignment_bank_test.claim(11);
  if (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->'available'->>'choice') is distinct from '1' then
    raise exception 'Approved question is not available to the teacher';
  end if;
  if (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->>'can_select_questions') is distinct from 'true'
    or (mirona_api.assignment_bank_questions(id(1),id(31),id(45),'choice')->0->>'id') is distinct from question::text then
    raise exception 'The approved bank did not open in hosted draft mode'; end if;
  if mirona_api.beta_save_assignment(id(1),id(31),id(45),0,jsonb_build_array(jsonb_build_object(
    'exercise','choice','count',1,'question_ids',array[question])),false) <> 1 then
    raise exception 'Teacher cannot save a draft with an approved question';
  end if;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,jsonb_build_array(jsonb_build_object(
      'exercise','choice','count',1,'question_ids',array[question])),true);
    raise exception 'Scored release gate was bypassed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

insert into auth.users(id,email) values(id(12),'learner@students.mirona.invalid');
insert into auth.sessions(id,user_id,created_at) values(id(112),id(12),now()),(id(114),id(12),now());
insert into profiles(org_id,id,display_name,auth_subject) values(id(1),id(22),'Learner',id(12));
insert into user_roles(org_id,profile_id,role) values(id(1),id(22),'student');
insert into students values(id(1),id(22));
insert into enrollments(org_id,id,student_id,class_id,started_at) values(id(1),id(33),id(22),id(31),now());
insert into student_devices(org_id,enrollment_id,student_id,class_id,digest,link_expires_at,consumed_at,session_id,session_expires_at)
 values(id(1),id(33),id(22),id(31),sha256('authored-assignment'::bytea),now()+interval '1 hour',now(),id(112),now()+interval '1 day');

savepoint hosted_playback;
insert into beta_gate(org_id,assignments_enabled) values(id(1),true);
set local role authenticated;
do $$
declare state jsonb; target_session uuid; second_session uuid; challenges jsonb;
begin
  perform assignment_bank_test.claim(11);
  if (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->>'can_publish') is distinct from 'true' then
    raise exception 'Hosted teacher did not get release access'; end if;
  challenges := '[{"exercise":"balloon-pop","count":1,"attempt_limit":2},
    {"exercise":"balloon-pop","count":1,"attempt_limit":null}]';
  begin
    perform mirona_api.beta_save_assignment(id(1),id(32),id(45),0,challenges,true);
    raise exception 'Teacher published for another class';
  exception when insufficient_privilege then null; end;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,
      '[{"exercise":"balloon-pop","count":1,"attempt_limit":0}]',true);
    raise exception 'Teacher saved a nonpositive attempt limit';
  exception when invalid_parameter_value then null; end;
  if mirona_api.beta_save_assignment(id(1),id(31),id(45),1,challenges,true) <> 2 then
    raise exception 'Hosted publication did not save a revision'; end if;

  perform assignment_bank_test.claim(12);
  perform set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb,'{session_id}',to_jsonb(id(114)))::text,true);
  begin
    perform mirona_api.open_local_practice(id(1),id(43),2,1);
    raise exception 'Unlinked hosted device opened the assignment';
  exception when insufficient_privilege then null; end;
  perform assignment_bank_test.claim(12);
  if (mirona_api.beta_student_home(id(1))->>'assignments_enabled') is distinct from 'true'
    or (mirona_api.local_assigned_challenges(id(1),id(43))->0->>'revision') is distinct from '2' then
    raise exception 'Hosted assignment is missing on a trusted device'; end if;
  state:=mirona_api.open_local_practice(id(1),id(43),2,1);
  target_session:=(state->>'session_id')::uuid;
  if state#>>'{question,prompt,instruction}' is distinct from 'Choose the balloon'
    or state::text like '%correctOption%' or state::text not like '%"paint"%' then
    raise exception 'Hosted playback returned the wrong question or data'; end if;
  begin
    perform mirona_api.open_local_practice(id(1),id(43),2,1,2);
    raise exception 'Learner opened a retake before completing the first attempt';
  exception when insufficient_privilege then null; end;
  state:=mirona_api.answer_local_practice(id(1),target_session,id(93),1,'b');
  if state->>'correct' is distinct from 'false' then raise exception 'Wrong hosted answer received credit'; end if;
  state:=mirona_api.answer_local_practice(id(1),target_session,id(94),1,'a');
  if state->>'completed' is distinct from 'true' or state->>'attempts' is distinct from '2' then
    raise exception 'Hosted scoring did not complete'; end if;
  state:=mirona_api.answer_local_practice(id(1),target_session,id(94),1,'a');
  if state->>'attempts' is distinct from '2' then raise exception 'Hosted retry duplicated the answer'; end if;
  if mirona_api.local_assigned_challenges(id(1),id(43))#>>'{0,can_retake}' is distinct from 'true' then
    raise exception 'Learner did not see the available retake'; end if;
  state:=mirona_api.open_local_practice(id(1),id(43),2,1,2);
  second_session:=(state->>'session_id')::uuid;
  if second_session is not distinct from target_session or state->>'answered' is distinct from '0' or
    mirona_api.open_local_practice(id(1),id(43),2,1,2)->>'session_id' is distinct from second_session::text then
    raise exception 'Retake did not create a distinct, resumable session'; end if;
  perform mirona_api.answer_local_practice(id(1),second_session,id(95),1,'a');
  if mirona_api.local_assigned_challenges(id(1),id(43))#>>'{0,can_retake}' is distinct from 'false' then
    raise exception 'Exhausted retake remained available'; end if;
  begin
    perform mirona_api.open_local_practice(id(1),id(43),2,1,3);
    raise exception 'Learner exceeded attempt limit';
  exception when insufficient_privilege then null; end;
  for attempt in 1..3 loop
    state:=mirona_api.open_local_practice(id(1),id(43),2,2,attempt);
    perform mirona_api.answer_local_practice(id(1),(state->>'session_id')::uuid,gen_random_uuid(),1,'a');
  end loop;
  if mirona_api.local_assigned_challenges(id(1),id(43))#>>'{1,can_retake}' is distinct from 'true' then
    raise exception 'Unlimited retake was capped'; end if;
  perform assignment_bank_test.claim(11);
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_results(id(1),id(31))) r
    where r->>'session_id'=target_session::text and r->>'retries'='1' and r->>'challenge_attempt'='1') or
    not exists(select 1 from jsonb_array_elements(mirona_api.beta_results(id(1),id(31))) r
    where r->>'session_id'=second_session::text and r->>'challenge_attempt'='2') then
    raise exception 'Hosted score did not appear in Teacher results'; end if;
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}')::text, true);
  perform mirona_api.release_lesson(id(1),id(45),'archive');
  perform mirona_api.release_lesson(id(1),id(45),'republish');
  if not exists(select 1 from mirona_api.published_catalog(id(1)) where version_id=id(45)) then
    raise exception 'Republishing did not restore the hosted lesson with an assignment activity'; end if;
end $$;
reset role;
rollback to hosted_playback;

savepoint class_curriculum;
update organizations set public_catalog=true where id=id(1);
update classes set public_student_login=true where org_id=id(1);
insert into teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(id(1),id(21),id(32),now());
set local role authenticated;
do $$
begin
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims',(current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text,true);
  perform mirona_api.set_class_curriculum_lesson(id(1),id(32),id(45),true);
  perform mirona_api.set_class_curriculum_lesson(id(1),id(31),id(45),false);
  if jsonb_array_length(mirona_api.class_curriculum(id(1),id(31)))<>1 or
    mirona_api.class_curriculum(id(1),id(31))#>>'{0,included}' is distinct from 'false' or
    mirona_api.class_curriculum(id(1),id(32))#>>'{0,included}' is distinct from 'true' then
    raise exception 'Curriculum removal affected another class'; end if;
  begin
    perform mirona_api.release_lesson(id(1),id(45),'archive');
    raise exception 'A school archive removed a lesson still needed in another class';
  exception when object_in_use then null; end;
  perform assignment_bank_test.claim(11);
  if mirona_api.staff_class_worlds(id(1),id(31)) <> '[]'::jsonb
    or jsonb_array_length(mirona_api.staff_class_worlds(id(1),id(32)))<>1 then
    raise exception 'One teacher sees the same lessons in both classes'; end if;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,'[{"exercise":"choice","count":1}]',false);
    raise exception 'Teacher assigned a lesson excluded from this class';
  exception when invalid_parameter_value then null; end;
  begin
    perform mirona_api.assignment_bank_questions(id(1),id(31),id(45),'choice');
    raise exception 'Teacher opened the bank for a lesson excluded from this class';
  exception when insufficient_privilege then null; end;
  begin
    perform mirona_api.video_save_assignment(id(1),id(31),id(45),0,false,'Fixture','Instructions',null,true,true,true,null,null,null);
    raise exception 'Teacher created video homework for an excluded lesson';
  exception when invalid_parameter_value then null; end;
  perform assignment_bank_test.claim(12);
  if mirona_api.beta_student_home(id(1))->'worlds' <> '[]'::jsonb then
    raise exception 'Learner sees a lesson from another class'; end if;
  begin
    perform mirona_api.beta_explore(id(1),id(45));
    raise exception 'Learner opened a hidden lesson directly';
  exception when insufficient_privilege then null; end;
  begin
    perform mirona_api.start_verified_choice(id(1),id(79),id(45),'pick');
    raise exception 'Learner opened verified choice for a hidden lesson';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  if mirona_api.public_student_worlds(id(31)) <> '[]'::jsonb
    or jsonb_array_length(mirona_api.public_student_worlds(id(32)))<>1 then
    raise exception 'Basic Practice did not use the selected class curriculum'; end if;
  begin
    perform mirona_api.public_student_explore(id(31),id(45));
    raise exception 'Public Explore exposed a hidden lesson directly';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback to class_curriculum;

update environment set name='local';
set local role authenticated;
do $$
declare preview jsonb; state jsonb; session_id uuid; original uuid; extra uuid; challenges jsonb;
begin
  perform assignment_bank_test.claim(11);
  if not (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->>'can_publish')::boolean then
    raise exception 'The local assignment cannot be published'; end if;
  preview := mirona_api.preview_assignment_questions(id(1),id(31),id(45),1);
  if (preview->0->>'prompt') is distinct from 'Prompt' or preview::text like '%correctOption%' then
    raise exception 'Preview is missing the authored question or exposes the answer'; end if;
  original := (preview->0->>'id')::uuid;
  begin
    perform mirona_api.preview_assignment_questions(id(1),id(32),id(45),1);
    raise exception 'Teacher previewed an unassigned class';
  exception when insufficient_privilege then null; end;
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  extra := mirona_api.submit_assignment_question(id(1),id(45),'Second prompt',array['One','Two','Three','Four'],1);
  perform assignment_bank_test.claim(11);
  if jsonb_array_length(mirona_api.assignment_bank_questions(id(1),id(31),id(45),'choice')) <> 1 then
    raise exception 'Question bank shows unapproved questions'; end if;
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  perform mirona_api.publish_assignment_question(id(1),extra);
  perform assignment_bank_test.claim(11);
  preview := mirona_api.assignment_bank_questions(id(1),id(31),id(45),'choice',0,array[extra, original]);
  if (preview->0->>'id') is distinct from extra::text or (preview->1->>'id') is distinct from original::text
    or preview::text like '%correctOption%' then raise exception 'Selection preview order or data exposure'; end if;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,jsonb_build_array(jsonb_build_object(
      'exercise','choice','count',2,'question_ids',array[extra, id(99)])),true);
    raise exception 'Unknown bank question was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,jsonb_build_array(jsonb_build_object(
      'exercise','choice','count',2,'question_ids',array[extra, extra])),true);
    raise exception 'Duplicate bank question was accepted';
  exception when invalid_parameter_value then null; end;
  challenges := jsonb_build_array(jsonb_build_object('exercise','choice','count',2,'question_ids',array[extra,original]));
  if mirona_api.beta_save_assignment(id(1),id(31),id(45),1,challenges,true) <> 2 then
    raise exception 'Local publication did not create an assignment revision'; end if;
  if (mirona_api.beta_assignment_editor(id(1),id(31),id(45))->'versions'->0->'challenges') is distinct from challenges then
    raise exception 'Exact bank selection was not saved in the assignment history'; end if;

  perform assignment_bank_test.claim(12);
  perform set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb,'{session_id}',to_jsonb(id(114)))::text,true);
  begin
    perform mirona_api.local_assigned_challenges(id(1),id(43));
    raise exception 'Unlinked device opened assigned practice';
  exception when insufficient_privilege then null; end;
  perform assignment_bank_test.claim(12);
  if (mirona_api.local_assigned_challenges(id(1),id(43))->0->>'revision') is distinct from '2' then
    raise exception 'Trusted student cannot see the new class assignment'; end if;
  state := mirona_api.open_local_practice(id(1),id(43),2,1);
  session_id := (state->>'session_id')::uuid;
  if (state->'question'->>'prompt') is distinct from 'Second prompt' or state::text like '%correctOption%' then
    raise exception 'Playback did not preserve the first selection or exposes the answer'; end if;
  state := mirona_api.answer_local_practice(id(1),session_id,id(80),1,'2');
  if (state->>'correct') is distinct from 'false' then raise exception 'Wrong choice received credit'; end if;
  state := mirona_api.answer_local_practice(id(1),session_id,id(81),1,'1');
  if (state->'question'->>'prompt') is distinct from 'Prompt' then raise exception 'Playback changed selection order'; end if;
  state := mirona_api.answer_local_practice(id(1),session_id,id(82),2,'1');
  if (state->>'completed') is distinct from 'true' or (state->>'first_correct') is distinct from '1'
    or (state->>'attempts') is distinct from '3' then raise exception 'Score or retry count is incorrect'; end if;
  begin
    perform mirona_api.open_local_practice(id(1),id(43),2,1,2);
    raise exception 'Existing assignment did not retain its one-attempt limit';
  exception when insufficient_privilege then null; end;
  perform assignment_bank_test.claim(11);
  if (mirona_api.beta_results(id(1),id(31))->0->>'retries') is distinct from '1' then
    raise exception 'Teacher results do not include the completed challenge'; end if;
  perform assignment_bank_test.claim(13);
  perform set_config('request.jwt.claims', (current_setting('request.jwt.claims')::jsonb || '{"aal":"aal2"}'::jsonb)::text, true);
  perform mirona_api.release_lesson(id(1),id(45),'archive');
  perform mirona_api.release_lesson(id(1),id(45),'republish');
end $$;
reset role;
rollback;
