begin;

alter table mirona_v2.classes add column curriculum_configured boolean not null default false;
create table mirona_v2.class_curriculum_lessons (
  org_id uuid not null, class_id uuid not null, lesson_id uuid not null, version_id uuid not null,
  primary key (org_id,class_id,lesson_id),
  foreign key (org_id,class_id) references mirona_v2.classes(org_id,id),
  foreign key (org_id,lesson_id,version_id) references mirona_v2.lesson_versions(org_id,lesson_id,id)
);
create index class_curriculum_version on mirona_v2.class_curriculum_lessons(org_id,version_id);
alter table mirona_v2.class_curriculum_lessons enable row level security;
revoke all on mirona_v2.class_curriculum_lessons from public,anon,authenticated,service_role;

-- Snapshot the published catalog for each existing hosted class, preserving the lessons it already shows.
insert into mirona_v2.class_curriculum_lessons(org_id,class_id,lesson_id,version_id)
select c.org_id,c.id,l.id,l.live_version_id from mirona_v2.classes c
join mirona_v2.lessons l on l.org_id=c.org_id
join mirona_v2.lesson_versions v on v.org_id=l.org_id and v.id=l.live_version_id and v.status='published'
join mirona_v2.beta_reviewed_lessons r on r.org_id=v.org_id and r.version_id=v.id and r.student_release
where exists(select 1 from mirona_v2.environment where singleton and name='staging')
  and exists(select 1 from mirona_v2.lesson_placements p where p.org_id=l.org_id and p.lesson_id=l.id);
update mirona_v2.classes set curriculum_configured=true
  where exists(select 1 from mirona_v2.environment where singleton and name='staging');

create function mirona_v2.class_lesson_available(p_org uuid,p_class uuid,p_version uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from mirona_v2.classes c
    where c.org_id=p_org and c.id=p_class and c.status='active'
      and (not c.curriculum_configured or exists(select 1 from mirona_v2.class_curriculum_lessons entry
        where entry.org_id=c.org_id and entry.class_id=c.id and entry.version_id=p_version)))
$$;

create function mirona_v2.class_worlds(p_org uuid,p_class uuid) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(w.value order by w.ordinality),'[]'::jsonb)
  from jsonb_array_elements(mirona_api.beta_worlds(p_org)) with ordinality w
  where mirona_v2.class_lesson_available(p_org,p_class,(w.value->>'version_id')::uuid)
$$;

create function mirona_api.staff_class_worlds(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'content:read')) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  return mirona_v2.class_worlds(p_org,p_class);
end $$;

create function mirona_api.class_curriculum(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.admin_grant(p_org,'content:read') then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if not exists(select 1 from mirona_v2.classes where org_id=p_org and id=p_class and status='active') then
    raise exception 'Class unavailable' using errcode='22023';
  end if;
  return (select coalesce(jsonb_agg(w.value || jsonb_build_object('included',
    mirona_v2.class_lesson_available(p_org,p_class,(w.value->>'version_id')::uuid)) order by w.ordinality),'[]'::jsonb)
    from jsonb_array_elements(mirona_api.beta_worlds(p_org)) with ordinality w);
end $$;

create function mirona_api.set_class_curriculum_lesson(p_org uuid,p_class uuid,p_version uuid,p_included boolean) returns void
language plpgsql security definer set search_path='' as $$
declare target_lesson uuid;
begin
  if not mirona_v2.admin_grant(p_org,'content:publish') then
    raise exception 'Access denied' using errcode='42501';
  end if;
  if p_included is null then raise exception 'Invalid curriculum change' using errcode='22023'; end if;
  perform 1 from mirona_v2.classes where org_id=p_org and id=p_class and status='active' for update;
  if not found then raise exception 'Class unavailable' using errcode='22023'; end if;
  select l.id into target_lesson from mirona_v2.lessons l where l.org_id=p_org and l.live_version_id=p_version for update;
  if target_lesson is null or not exists(select 1 from jsonb_array_elements(mirona_api.beta_worlds(p_org)) w
    where w->>'version_id'=p_version::text) then raise exception 'Lesson unavailable' using errcode='22023'; end if;

  -- Convert older or local classes on their first explicit edit.
  update mirona_v2.classes set curriculum_configured=true where org_id=p_org and id=p_class and not curriculum_configured;
  if found then
    insert into mirona_v2.class_curriculum_lessons(org_id,class_id,lesson_id,version_id)
      select p_org,p_class,(w->>'lesson_id')::uuid,(w->>'version_id')::uuid
      from jsonb_array_elements(mirona_api.beta_worlds(p_org)) w;
  end if;

  if p_included then
    insert into mirona_v2.class_curriculum_lessons(org_id,class_id,lesson_id,version_id)
      values(p_org,p_class,target_lesson,p_version)
      on conflict (org_id,class_id,lesson_id) do update set version_id=excluded.version_id
        where class_curriculum_lessons.version_id is distinct from excluded.version_id;
  else
    delete from mirona_v2.class_curriculum_lessons where org_id=p_org and class_id=p_class and version_id=p_version;
  end if;
  if found then
    perform mirona_v2.record_event(p_org,case when p_included then 'class_lesson_added' else 'class_lesson_removed' end,'class',p_class);
  end if;
end $$;

create function mirona_v2.protect_class_curriculum_version() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.live_version_id is distinct from old.live_version_id and exists(
    select 1 from mirona_v2.class_curriculum_lessons where org_id=old.org_id and version_id=old.live_version_id
  ) then
    raise exception 'Lesson version is in a class curriculum' using errcode='55006';
  end if;
  return new;
end $$;
create trigger protect_class_curriculum_version before update of live_version_id on mirona_v2.lessons
for each row execute function mirona_v2.protect_class_curriculum_version();

revoke all on function mirona_v2.class_lesson_available(uuid,uuid,uuid),mirona_v2.class_worlds(uuid,uuid),
  mirona_v2.protect_class_curriculum_version(),mirona_api.staff_class_worlds(uuid,uuid),
  mirona_api.class_curriculum(uuid,uuid),mirona_api.set_class_curriculum_lesson(uuid,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;
grant execute on function mirona_api.staff_class_worlds(uuid,uuid),mirona_api.class_curriculum(uuid,uuid),
  mirona_api.set_class_curriculum_lesson(uuid,uuid,uuid,boolean) to authenticated;

create or replace function mirona_api.create_class(p_org uuid, p_title text, p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare class_id uuid;
begin
  if not mirona_v2.admin_grant(p_org, 'roster:write') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 80
    or p_code is null or upper(btrim(p_code)) !~ '^[A-Z0-9-]{1,16}$' then
    raise exception 'Invalid class' using errcode = '22023';
  end if;
  insert into mirona_v2.classes(org_id, title, code, curriculum_configured)
  values (p_org, btrim(p_title), upper(btrim(p_code)), true) returning id into class_id;
  perform mirona_v2.record_event(p_org, 'class_created', 'class', class_id);
  return class_id;
end $$;

create or replace function mirona_api.beta_student_home(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare sid uuid:=mirona_v2.actor(p_org); group_id uuid; group_name text;
begin
  if not mirona_v2.own_student(p_org,sid) then raise exception 'Access denied' using errcode='42501'; end if;
  select c.id,c.title into group_id,group_name from mirona_v2.enrollments e join mirona_v2.classes c
    on c.org_id=e.org_id and c.id=e.class_id and c.status='active'
    where e.org_id=p_org and e.student_id=sid and e.started_at<=now() and (e.ended_at is null or e.ended_at>now())
    order by e.started_at desc limit 1;
  return jsonb_build_object('class_name',group_name,'assignments_enabled',group_id is not null and mirona_v2.hosted_assignments_enabled(p_org),'worlds',
    case when group_id is null then '[]'::jsonb else mirona_v2.class_worlds(p_org,group_id) end);
end $$;

create or replace function mirona_api.beta_explore(p_org uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_worlds(p_org)) as w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  if mirona_v2.own_student(p_org,mirona_v2.actor(p_org)) and not exists(
    select 1 from jsonb_array_elements(mirona_api.beta_student_home(p_org)->'worlds') w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  return mirona_v2.released_reading(p_org,p_version);
end $$;

create or replace function mirona_api.public_student_worlds(p_class uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$ select mirona_v2.class_worlds(mirona_v2.public_student_org(p_class),p_class) $$;

create or replace function mirona_api.public_student_explore(p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare org uuid:=mirona_v2.public_student_org(p_class);
begin
  if not exists(select 1 from jsonb_array_elements(mirona_v2.class_worlds(org,p_class)) w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  return mirona_v2.released_reading(org,p_version);
end $$;

create or replace function mirona_api.beta_assignment_editor_base(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare lesson uuid;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_v2.class_worlds(p_org,p_class)) w where w->>'version_id'=p_version::text;
  if lesson is null then raise exception 'Lesson unavailable' using errcode='22023'; end if;
  return jsonb_build_object('available',mirona_v2.beta_eligible_counts(p_org,p_version),'can_publish',false,'versions',
    coalesce((select jsonb_agg(jsonb_build_object('revision',a.revision,'published',a.published,
      'lesson_version_id',a.lesson_version_id,'challenges',a.challenges) order by a.revision desc)
    from mirona_v2.beta_assignment_versions a where a.org_id=p_org and a.class_id=p_class and a.lesson_id=lesson),'[]'::jsonb));
end $$;

create or replace function mirona_api.beta_save_assignment_draft(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path = ''
as $$
declare lesson uuid; revision_now int; counts jsonb; challenge jsonb; exercise text; requested int;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_publish is distinct from false then raise exception 'Publishing not enabled' using errcode='42501'; end if;
  perform 1 from mirona_v2.classes c where c.org_id=p_org and c.id=p_class and c.status='active' for update;
  if not found or not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Class unavailable' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_v2.class_worlds(p_org,p_class)) w where w->>'version_id'=p_version::text;
  if lesson is null then raise exception 'Lesson unavailable' using errcode='22023'; end if;
  if jsonb_typeof(p_challenges) is distinct from 'array' then raise exception 'Invalid challenges' using errcode='22023'; end if;
  if jsonb_array_length(p_challenges) not between 1 and 32 then raise exception 'Invalid challenges' using errcode='22023'; end if;
  counts := mirona_v2.beta_eligible_counts(p_org,p_version);
  for challenge in select value from jsonb_array_elements(p_challenges) loop
    exercise := challenge->>'exercise';
    if jsonb_typeof(challenge) is distinct from 'object' or jsonb_typeof(challenge->'exercise') is distinct from 'string'
      or jsonb_typeof(challenge->'count') is distinct from 'number' or challenge->>'count' !~ '^[1-9][0-9]{0,2}$'
      or challenge - array['exercise','count'] <> '{}'::jsonb then raise exception 'Invalid challenge' using errcode='22023'; end if;
    requested := (challenge->>'count')::int;
    if requested>100 or requested>coalesce((counts->>exercise)::int,0) then raise exception 'Insufficient eligible questions' using errcode='22023'; end if;
  end loop;
  select coalesce(max(a.revision),0) into revision_now from mirona_v2.beta_assignment_versions a
    where a.org_id=p_org and a.class_id=p_class and a.lesson_id=lesson;
  if revision_now is distinct from p_expected then raise exception 'Configuration changed' using errcode='40001'; end if;
  insert into mirona_v2.beta_assignment_versions(org_id,class_id,lesson_id,revision,lesson_version_id,challenges,created_by)
    values(p_org,p_class,lesson,revision_now+1,p_version,p_challenges,mirona_v2.actor(p_org));
  perform mirona_v2.record_event(p_org,'beta_assignment_drafted','lesson',lesson);
  return revision_now+1;
end $$;

create or replace function mirona_api.assignment_bank_questions(p_org uuid,p_class uuid,p_version uuid,p_exercise text,
  p_offset integer default 0,p_selected uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
    or not mirona_v2.class_lesson_available(p_org,p_class,p_version)
    then raise exception 'Question bank unavailable' using errcode='42501'; end if;
  if p_offset is null or p_offset<0 or cardinality(p_selected)>100
    then raise exception 'Invalid question bank request' using errcode='22023'; end if;

  return (select coalesce(jsonb_agg(jsonb_build_object('id',q.id,
    'prompt',case when jsonb_typeof(q.payload->'prompt')='string' then q.payload->>'prompt'
      else concat_ws(' ',q.payload#>>'{prompt,instruction}',q.payload#>>'{prompt,text}') end,
    'visual',q.payload->'visual','imageKey',q.payload->>'imageKey',
    'options',(select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',opt->>'id','label',opt->>'label','paint',opt->'paint')) order by ord)
      from jsonb_array_elements(q.payload->'options') with ordinality o(opt,ord)))
    order by array_position(p_selected,q.id),q.id),'[]'::jsonb) from (
    select id,payload from (
      select id,payload,row_number() over(partition by payload->>'contentKey' order by id) as content_rank
      from mirona_v2.assignment_bank_items(p_org,p_version,p_exercise)
      where p_selected is null or id=any(p_selected)
    ) matching where p_selected is not null or content_rank=1
    order by array_position(p_selected,id),id
    limit (case when p_selected is null then 26 else 100 end) offset p_offset
  ) q);
end $$;

create or replace function mirona_api.preview_assignment_questions(p_org uuid,p_class uuid,p_version uuid,p_count integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.local_assignment_ready(p_org,p_version)
    or not mirona_v2.class_lesson_available(p_org,p_class,p_version)
    then raise exception 'Preview unavailable' using errcode='42501'; end if;
  if p_count is null or p_count not between 1 and 100
    then raise exception 'Invalid preview size' using errcode='22023'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(sample) order by sample.id),'[]'::jsonb) from (
    select q.id,q.payload->>'prompt' as prompt,(select jsonb_agg(jsonb_build_object('id',opt->>'id','label',opt->>'label') order by ord)
      from jsonb_array_elements(q.payload->'options') with ordinality choices(opt,ord)) as options
    from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
      on q.org_id=lq.org_id and q.id=lq.question_version_id
    where lq.org_id=p_org and lq.lesson_version_id=p_version and q.status='published' and q.registry_key='choice'
      and q.payload->>'targetVersion'=p_version::text
      and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload)
    order by q.id limit p_count
  ) sample);
end $$;

create or replace function mirona_api.local_assigned_challenges(p_org uuid,p_lesson uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare enrollment mirona_v2.enrollments:=mirona_v2.local_practice_enrollment(p_org);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'revision',a.revision,'challenge',step.ordinality,'exercise',step.value->>'exercise','count',step.value->'count',
    'completed',r.completed_at is not null,'started',r.session_id is not null,
    'attempt_no',coalesce(r.attempt_no,1),'attempt_limit',cap.limit_value,
    'can_retake',a.revision=latest.revision
      and (cap.limit_value is null or coalesce(r.attempt_no,1)<cap.limit_value)
  ) order by a.revision desc,step.ordinality),'[]')
    from mirona_v2.beta_assignment_versions a
    cross join lateral (select max(newer.revision) as revision from mirona_v2.beta_assignment_versions newer
      where newer.org_id=a.org_id and newer.class_id=a.class_id and newer.lesson_id=a.lesson_id and newer.published) latest
    cross join lateral jsonb_array_elements(a.challenges) with ordinality step
    cross join lateral (select mirona_v2.practice_attempt_limit(step.value) as limit_value) cap
    left join lateral (
      select run.session_id,run.attempt_no,s.completed_at from mirona_v2.local_practice_runs run
      join mirona_v2.learning_sessions s on s.org_id=run.org_id and s.id=run.session_id
      where run.org_id=a.org_id and run.enrollment_id=enrollment.id and run.lesson_id=a.lesson_id
        and run.assignment_revision=a.revision and run.challenge=step.ordinality
      order by run.attempt_no desc limit 1
    ) r on true
    where a.org_id=p_org and a.class_id=enrollment.class_id and a.lesson_id=p_lesson and a.published
      and mirona_v2.assignment_version_ready(a.org_id,a.lesson_version_id)
      and mirona_v2.class_lesson_available(a.org_id,a.class_id,a.lesson_version_id)
      and (a.revision=latest.revision or (r.session_id is not null and r.completed_at is null)));
end $$;

create or replace function mirona_api.open_local_practice(p_org uuid,p_lesson uuid,p_revision int,p_challenge int,p_attempt bigint) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare enrollment mirona_v2.enrollments:=mirona_v2.local_practice_enrollment(p_org);
  locked_class uuid:=enrollment.class_id;
  assigned mirona_v2.beta_assignment_versions; target_session uuid;
  previous_attempt bigint:=0; previous_completed boolean:=false;
  requested_attempt bigint; attempt_limit bigint; settings jsonb; wanted int; inserted int;
begin
  -- Serialize creation against publication and concurrent opens of the same attempt.
  perform 1 from mirona_v2.classes c where c.org_id=p_org and c.id=locked_class for update;
  enrollment:=mirona_v2.local_practice_enrollment(p_org);
  if enrollment.class_id is distinct from locked_class then
    raise exception 'Challenge unavailable' using errcode='42501';
  end if;
  select r.attempt_no,s.completed_at is not null into previous_attempt,previous_completed
    from mirona_v2.local_practice_runs r
    join mirona_v2.learning_sessions s on s.org_id=r.org_id and s.id=r.session_id
    where r.org_id=p_org and r.enrollment_id=enrollment.id and r.lesson_id=p_lesson
      and r.assignment_revision=p_revision and r.challenge=p_challenge
    order by r.attempt_no desc limit 1;
  previous_attempt:=coalesce(previous_attempt,0);
  requested_attempt:=coalesce(p_attempt,greatest(previous_attempt,1));
  select r.session_id into target_session from mirona_v2.local_practice_runs r where r.org_id=p_org
    and r.enrollment_id=enrollment.id and r.lesson_id=p_lesson and r.assignment_revision=p_revision
    and r.challenge=p_challenge and r.attempt_no=requested_attempt
    and exists(select 1 from mirona_v2.learning_sessions s where s.org_id=r.org_id and s.id=r.session_id
      and mirona_v2.class_lesson_available(p_org,enrollment.class_id,s.lesson_version_id));
  if found then return mirona_v2.local_practice_state(p_org,target_session); end if;

  select a.* into assigned from mirona_v2.beta_assignment_versions a where a.org_id=p_org
    and a.class_id=enrollment.class_id and a.lesson_id=p_lesson and a.published
    order by a.revision desc limit 1;
  if not found or assigned.revision is distinct from p_revision or not mirona_v2.assignment_version_ready(p_org,assigned.lesson_version_id)
    or not mirona_v2.class_lesson_available(p_org,enrollment.class_id,assigned.lesson_version_id)
    or p_challenge is null or p_challenge not between 1 and jsonb_array_length(assigned.challenges)
    then raise exception 'Challenge unavailable' using errcode='42501'; end if;
  settings:=assigned.challenges->(p_challenge-1);
  attempt_limit:=mirona_v2.practice_attempt_limit(settings);
  if requested_attempt<>previous_attempt+1 or (previous_attempt>0 and not previous_completed)
    or (attempt_limit is not null and requested_attempt>attempt_limit) then
    raise exception 'Attempt unavailable' using errcode='42501';
  end if;
  wanted:=(settings->>'count')::int;
  target_session:=gen_random_uuid();
  insert into mirona_v2.learning_sessions(org_id,id,student_id,lesson_version_id,activity_key,enrollment_id,class_id,scoring_version,started_at)
    values(p_org,target_session,enrollment.student_id,assigned.lesson_version_id,'local-assigned-practice',
      enrollment.id,enrollment.class_id,'local-choice-practice-v1',now());
  insert into mirona_v2.local_practice_runs(org_id,session_id,enrollment_id,class_id,lesson_id,assignment_revision,challenge,attempt_no)
    values(p_org,target_session,enrollment.id,enrollment.class_id,p_lesson,p_revision,p_challenge,requested_attempt);
  if settings ? 'question_ids' then
    insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
      select p_org,target_session,selected.ordinal,assigned.lesson_version_id,q.id
      from jsonb_array_elements_text(settings->'question_ids') with ordinality selected(id,ordinal)
      join mirona_v2.assignment_bank_items(p_org,assigned.lesson_version_id,settings->>'exercise') q on q.id::text=selected.id;
  elsif mirona_v2.hosted_assignments_enabled(p_org) then
    insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
      select p_org,target_session,row_number() over(order by random()),assigned.lesson_version_id,picked.id
      from (select eligible.id from (
        select distinct on (q.payload->>'contentKey') q.id
        from mirona_v2.assignment_bank_items(p_org,assigned.lesson_version_id,settings->>'exercise') q
        order by q.payload->>'contentKey',random()
      ) eligible order by random() limit wanted) picked;
  else
    insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
      select p_org,target_session,row_number() over(order by random()),assigned.lesson_version_id,picked.id
      from (select eligible.id from (
        select distinct on (q.payload->>'contentKey') q.id
        from mirona_v2.lesson_questions lq join mirona_v2.question_versions q on q.org_id=lq.org_id and q.id=lq.question_version_id
        where lq.org_id=p_org and lq.lesson_version_id=assigned.lesson_version_id and q.registry_key=settings->>'exercise'
          and q.status='published' and mirona_v2.local_assignment_question(q.registry_key,lq.lesson_version_id,q.payload)
        order by q.payload->>'contentKey',random()
      ) eligible order by random() limit wanted) picked;
  end if;
  get diagnostics inserted=row_count;
  if inserted<>wanted then raise exception 'Question bank unavailable' using errcode='22023'; end if;
  return mirona_v2.local_practice_state(p_org,target_session);
end $$;

create or replace function mirona_api.answer_local_practice(p_org uuid,p_session uuid,p_event uuid,p_ordinal int,p_option text) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare enrollment mirona_v2.enrollments:=mirona_v2.local_practice_enrollment(p_org);
  s mirona_v2.learning_sessions; previous mirona_v2.answer_attempts; q mirona_v2.question_versions;
  state jsonb; step int; right_answer boolean;
begin
  if p_event is null or p_ordinal is null or p_option is null or length(p_option) not between 1 and 120
    then raise exception 'Answer unavailable' using errcode='22023'; end if;
  select ls.* into s from mirona_v2.learning_sessions ls join mirona_v2.local_practice_runs r
    on r.org_id=ls.org_id and r.session_id=ls.id
    where ls.org_id=p_org and ls.id=p_session and r.enrollment_id=enrollment.id and ls.student_id=enrollment.student_id
    and mirona_v2.class_lesson_available(p_org,enrollment.class_id,ls.lesson_version_id)
    for update of ls;
  if not found then raise exception 'School practice unavailable' using errcode='42501'; end if;
  select * into previous from mirona_v2.answer_attempts where org_id=p_org and id=p_event;
  if found then
    if previous.session_id<>p_session or previous.question_ordinal<>p_ordinal or previous.selection<>to_jsonb(p_option)
      then raise exception 'Submission conflict' using errcode='23505'; end if;
    return mirona_v2.local_practice_state(p_org,p_session)||jsonb_build_object('correct',previous.correct);
  end if;
  state:=mirona_v2.local_practice_state(p_org,p_session);
  if (state->'question'->>'ordinal')::int is distinct from p_ordinal
    then raise exception 'Question changed' using errcode='40001'; end if;
  select v.* into strict q from mirona_v2.session_questions sq join mirona_v2.question_versions v
    on v.org_id=sq.org_id and v.id=sq.question_version_id
    where sq.org_id=p_org and sq.session_id=p_session and sq.ordinal=p_ordinal;
  if not exists(select 1 from jsonb_array_elements(q.payload->'options') opt where opt->>'id'=p_option)
    then raise exception 'Answer option unavailable' using errcode='22023'; end if;
  select count(*)+1 into step from mirona_v2.answer_attempts a
    where a.org_id=p_org and a.session_id=p_session and a.question_ordinal=p_ordinal;
  right_answer:=p_option=q.payload->>'correctOption';
  insert into mirona_v2.answer_attempts(org_id,id,session_id,lesson_version_id,question_version_id,
    question_ordinal,attempt_ordinal,correct,selection,answered_at)
    values(p_org,p_event,p_session,s.lesson_version_id,q.id,p_ordinal,step,right_answer,to_jsonb(p_option),now());
  if right_answer and p_ordinal=(state->>'total')::int then
    update mirona_v2.learning_sessions set completed_at=clock_timestamp(),revision=revision+1
      where org_id=p_org and id=p_session;
  end if;
  return mirona_v2.local_practice_state(p_org,p_session)||jsonb_build_object('correct',right_answer);
end $$;

create or replace function mirona_api.video_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.class_lesson_available(p_org,p_class,p_version) then raise exception 'Access denied' using errcode='42501'; end if;
  return (select to_jsonb(v) from mirona_v2.video_assignments v where v.org_id=p_org and v.class_id=p_class
    and v.lesson_id=(select lesson_id from mirona_v2.lesson_versions where org_id=p_org and id=p_version) order by revision desc limit 1);
end $$;

create or replace function mirona_api.video_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_publish boolean,
  p_title text,p_instructions text,p_reference text,p_camera boolean,p_upload boolean,p_retakes boolean,
  p_max_seconds int,p_max_bytes bigint,p_due timestamptz) returns int
language plpgsql security definer set search_path='' as $$
declare lesson uuid; latest int; assignment uuid;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  perform 1 from mirona_v2.classes where org_id=p_org and id=p_class and status='active' for update;
  if not found or not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_v2.class_worlds(p_org,p_class)) w where w->>'version_id'=p_version::text;
  if lesson is null or p_title is null or length(btrim(p_title)) not between 1 and 120
    or p_instructions is null or length(btrim(p_instructions)) not between 1 and 4000
    or p_reference is not null and (p_reference !~ '^https://[^[:space:]]+$' or length(p_reference)>1000)
    then raise exception 'Invalid video assignment' using errcode='22023'; end if;
  if p_publish and not exists(select 1 from mirona_v2.video_policy where org_id=p_org and drive_ready)
    then raise exception 'Video policy unavailable' using errcode='42501'; end if;
  select coalesce(max(revision),0) into latest from mirona_v2.video_assignments where org_id=p_org and class_id=p_class and lesson_id=lesson;
  if latest is distinct from p_expected then raise exception 'Configuration changed' using errcode='40001'; end if;
  insert into mirona_v2.video_assignments(org_id,class_id,lesson_id,lesson_version_id,revision,published,title,instructions,reference_url,
    camera,upload,retakes,max_seconds,max_bytes,due_at,created_by)
  values(p_org,p_class,lesson,p_version,latest+1,p_publish,btrim(p_title),btrim(p_instructions),p_reference,p_camera,p_upload,p_retakes,
    p_max_seconds,p_max_bytes,p_due,mirona_v2.actor(p_org)) returning id into assignment;
  perform mirona_v2.record_event(p_org,case when p_publish then 'video_assignment_published' else 'video_assignment_drafted' end,'video_assignment',assignment);
  return latest+1;
end $$;

create or replace function mirona_api.video_student_assignment(p_org uuid,p_lesson uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare learner mirona_v2.enrollments:=mirona_v2.video_learner(p_org);
begin
  return (select jsonb_build_object('assignment',to_jsonb(a)-'created_by','consent',coalesce(c.granted,false),
    'consent_version',v.consent_version,'notice',v.notice,'drive_ready',v.drive_ready,
    'submission',case when s.id is not null then mirona_v2.video_public_submission(s) end)
    from mirona_v2.video_assignments a join mirona_v2.video_policy v on v.org_id=a.org_id
    left join mirona_v2.video_consents c on c.org_id=a.org_id and c.student_id=learner.student_id and c.version=v.consent_version
    left join lateral (select * from mirona_v2.video_submissions sub where sub.org_id=a.org_id and sub.assignment_id=a.id
      and sub.student_id=learner.student_id order by sub.status='deleted',sub.created_at desc,sub.id desc limit 1) s on true
    where a.org_id=p_org and a.class_id=learner.class_id and a.lesson_id=p_lesson and a.published
      and mirona_v2.class_lesson_available(a.org_id,a.class_id,a.lesson_version_id)
    order by a.revision desc limit 1);
end $$;

create or replace function mirona_v2.video_submission_allowed(p_org uuid,p_assignment uuid,p_source text,p_size bigint) returns mirona_v2.enrollments
language plpgsql stable set search_path='' as $$
declare learner mirona_v2.enrollments:=mirona_v2.video_learner(p_org);
begin
  if not exists(select 1 from mirona_v2.video_assignments a join mirona_v2.video_policy v on v.org_id=a.org_id
    join mirona_v2.video_consents c on c.org_id=a.org_id and c.student_id=learner.student_id and c.version=v.consent_version and c.granted
    where a.org_id=p_org and a.id=p_assignment and a.class_id=learner.class_id and a.published and v.drive_ready
      and mirona_v2.class_lesson_available(a.org_id,a.class_id,a.lesson_version_id)
      and not exists(select 1 from mirona_v2.video_assignments newer where newer.org_id=a.org_id and newer.class_id=a.class_id
        and newer.lesson_id=a.lesson_id and newer.published and newer.revision>a.revision)
      and (a.due_at is null or a.due_at>=now()) and p_size>0 and (a.max_bytes is null or p_size<=a.max_bytes)
      and ((p_source='camera' and a.camera) or (p_source='upload' and a.upload)))
    then raise exception 'Video submission unavailable' using errcode='42501'; end if;
  return learner;
end $$;

commit;
