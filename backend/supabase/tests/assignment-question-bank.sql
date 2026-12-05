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
  select id(1),id(23),permission,id(23) from unnest(array['content:edit','content:review','content:publish']) permission;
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
update lessons set live_version_id=id(45) where id=id(43);
insert into beta_reviewed_lessons(org_id,version_id,lesson_number,approved_by,student_release) values
  (id(1),id(45),1,id(21),true),(id(1),id(46),2,id(21),false);
set local role authenticated;
select assignment_bank_test.claim(11);
do $$
declare question uuid;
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
    perform mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three',' one '],1);
    raise exception 'Duplicate answer choices accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform mirona_api.submit_assignment_question(id(1),id(46),'Prompt',array['One','Two','Three','Four'],1);
    raise exception 'Unpublished lesson accepted';
  exception when invalid_parameter_value then null; end;
  question := mirona_api.submit_assignment_question(id(1),id(45),'Prompt',array['One','Two','Three','Four'],1);
  perform assignment_bank_test.claim(11);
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
  if mirona_api.beta_save_assignment(id(1),id(31),id(45),0,'[{"exercise":"choice","count":1}]',false) <> 1 then
    raise exception 'Teacher cannot save a draft with an approved question';
  end if;
  begin
    perform mirona_api.beta_save_assignment(id(1),id(31),id(45),1,'[{"exercise":"choice","count":1}]',true);
    raise exception 'Scored release gate was bypassed';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
