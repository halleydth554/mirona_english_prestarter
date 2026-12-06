begin;

-- The release switch stays off for every school until an operator enables it.
alter table mirona_v2.beta_gate drop constraint beta_playback_pending;

create function mirona_v2.hosted_assignments_enabled(p_org uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from mirona_v2.environment e cross join mirona_v2.beta_gate g
    where e.singleton and e.name='staging' and g.org_id=p_org and g.assignments_enabled)
$$;

create function mirona_v2.assignment_version_ready(p_org uuid,p_version uuid) returns boolean
language sql stable set search_path='' as $$
  select mirona_v2.local_assignment_ready(p_org,p_version) or
    (mirona_v2.hosted_assignments_enabled(p_org) and mirona_v2.staff_assignment_bank_enabled(p_org,p_version))
$$;

create or replace function mirona_v2.local_practice_enrollment(p_org uuid) returns mirona_v2.enrollments
language plpgsql stable set search_path='' as $$
begin
  if not (mirona_v2.hosted_assignments_enabled(p_org) or
    exists(select 1 from mirona_v2.environment where singleton and name='local'))
    then raise exception 'School practice unavailable' using errcode='42501'; end if;
  return mirona_v2.video_learner(p_org);
end $$;

alter function mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) rename to beta_save_assignment_with_bank;
revoke all on function mirona_api.beta_save_assignment_with_bank(uuid,uuid,uuid,int,jsonb,boolean)
  from public,anon,authenticated,service_role;

create function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare new_revision int; target_lesson uuid; challenge jsonb; eligible_count int;
begin
  if p_publish is distinct from true or mirona_v2.local_assignment_ready(p_org,p_version) then
    return mirona_api.beta_save_assignment_with_bank(p_org,p_class,p_version,p_expected,p_challenges,p_publish);
  end if;
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.assignment_version_ready(p_org,p_version) then
    raise exception 'Publishing not enabled' using errcode='42501';
  end if;
  new_revision:=mirona_api.beta_save_assignment_with_bank(p_org,p_class,p_version,p_expected,p_challenges,false);

  -- Hosted count-only drafts can draw from the same bank as explicit selections.
  for challenge in select value from jsonb_array_elements(p_challenges) where not (value ? 'question_ids') loop
    select count(distinct payload->>'contentKey') into eligible_count
    from mirona_v2.assignment_bank_items(p_org,p_version,challenge->>'exercise');
    if eligible_count < (challenge->>'count')::int then
      raise exception 'Question bank unavailable' using errcode='22023';
    end if;
  end loop;
  insert into mirona_v2.activities(org_id,lesson_version_id,activity_key,registry_key,display_order)
    values(p_org,p_version,'local-assigned-practice','local-choice-practice',1) on conflict do nothing;
  update mirona_v2.beta_assignment_versions set published=true
    where org_id=p_org and class_id=p_class and lesson_version_id=p_version and revision=new_revision
    returning lesson_id into strict target_lesson;
  perform mirona_v2.record_event(p_org,'assignment_published','lesson',target_lesson);
  return new_revision;
end $$;

revoke all on function mirona_v2.hosted_assignments_enabled(uuid),mirona_v2.assignment_version_ready(uuid,uuid),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) to authenticated;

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
    case when group_id is null then '[]'::jsonb else mirona_api.beta_worlds(p_org) end);
end $$;

create or replace function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select base.data || jsonb_build_object(
    'can_publish',mirona_v2.assignment_version_ready(p_org,p_version) and base.data->'available'<>'{}'::jsonb,
    'can_select_questions',mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
      and (mirona_v2.local_assignment_ready(p_org,p_version) or exists(
        select 1 from jsonb_object_keys(base.data->'available') exercises(exercise)
        cross join lateral mirona_v2.assignment_bank_items(p_org,p_version,exercises.exercise))))
  from (select mirona_api.beta_assignment_editor_base(p_org,p_class,p_version) data) base
$$;

create or replace function mirona_v2.local_practice_state(p_org uuid,p_session uuid) returns jsonb
language sql stable set search_path=''
as $$
  select jsonb_build_object('session_id',s.id,'completed',s.completed_at is not null,
    'answered',stats.answered,'first_correct',stats.first_correct,'attempts',stats.attempts,'total',plan.total,
    'question',case when pending.ordinal is not null then jsonb_build_object('ordinal',pending.ordinal,
      'prompt',pending.payload->'prompt','visual',pending.payload->'visual','imageKey',pending.payload->>'imageKey',
      'options',(select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',opt->>'id','label',opt->>'label','paint',opt->'paint'))
        order by md5(s.id::text||pending.ordinal::text||(opt->>'id')))
        from jsonb_array_elements(pending.payload->'options') opt)) end)
  from mirona_v2.learning_sessions s
  cross join lateral (
    select count(*) filter(where a.correct) answered,count(*) filter(where a.correct and a.attempt_ordinal=1) first_correct,
      count(*) attempts
    from mirona_v2.answer_attempts a where a.org_id=s.org_id and a.session_id=s.id
  ) stats
  cross join lateral (
    select count(*) total from mirona_v2.session_questions sq where sq.org_id=s.org_id and sq.session_id=s.id
  ) plan
  left join lateral (
    select sq.ordinal,q.payload from mirona_v2.session_questions sq join mirona_v2.question_versions q
      on q.org_id=sq.org_id and q.id=sq.question_version_id
    where sq.org_id=s.org_id and sq.session_id=s.id and sq.ordinal=stats.answered+1
  ) pending on true
  where s.org_id=p_org and s.id=p_session
$$;

create or replace function mirona_api.local_assigned_challenges(p_org uuid,p_lesson uuid) returns jsonb
language plpgsql stable security definer set search_path=''
as $$
declare enrollment mirona_v2.enrollments:=mirona_v2.local_practice_enrollment(p_org);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('revision',a.revision,'challenge',step.ordinality,
    'exercise',step.value->>'exercise','count',step.value->'count','completed',s.completed_at is not null,
    'started',s.id is not null) order by a.revision desc,step.ordinality),'[]')
    from mirona_v2.beta_assignment_versions a
    cross join lateral jsonb_array_elements(a.challenges) with ordinality step
    left join mirona_v2.local_practice_runs r on r.org_id=a.org_id and r.enrollment_id=enrollment.id
      and r.lesson_id=a.lesson_id and r.assignment_revision=a.revision and r.challenge=step.ordinality
    left join mirona_v2.learning_sessions s on s.org_id=r.org_id and s.id=r.session_id
    where a.org_id=p_org and a.class_id=enrollment.class_id and a.lesson_id=p_lesson and a.published
      and mirona_v2.assignment_version_ready(a.org_id,a.lesson_version_id)
      and (a.revision=(select max(newer.revision) from mirona_v2.beta_assignment_versions newer
        where newer.org_id=a.org_id and newer.class_id=a.class_id and newer.lesson_id=a.lesson_id and newer.published)
        or (s.id is not null and s.completed_at is null)));
end $$;

create or replace function mirona_api.open_local_practice(p_org uuid,p_lesson uuid,p_revision int,p_challenge int) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare enrollment mirona_v2.enrollments:=mirona_v2.local_practice_enrollment(p_org);
  assigned mirona_v2.beta_assignment_versions; target_session uuid; settings jsonb; wanted int; inserted int;
begin
  select r.session_id into target_session from mirona_v2.local_practice_runs r where r.org_id=p_org
    and r.enrollment_id=enrollment.id and r.lesson_id=p_lesson and r.assignment_revision=p_revision and r.challenge=p_challenge;
  if found then return mirona_v2.local_practice_state(p_org,target_session); end if;
  -- Serialize initial creation with publication and a second tab opening the same assignment.
  perform 1 from mirona_v2.classes c where c.org_id=p_org and c.id=enrollment.class_id for update;
  enrollment:=mirona_v2.local_practice_enrollment(p_org);
  select r.session_id into target_session from mirona_v2.local_practice_runs r where r.org_id=p_org
    and r.enrollment_id=enrollment.id and r.lesson_id=p_lesson and r.assignment_revision=p_revision and r.challenge=p_challenge;
  if found then return mirona_v2.local_practice_state(p_org,target_session); end if;
  select a.* into assigned from mirona_v2.beta_assignment_versions a where a.org_id=p_org
    and a.class_id=enrollment.class_id and a.lesson_id=p_lesson and a.published
    order by a.revision desc limit 1;
  if not found or assigned.revision is distinct from p_revision or not mirona_v2.assignment_version_ready(p_org,assigned.lesson_version_id)
    or p_challenge is null or p_challenge not between 1 and jsonb_array_length(assigned.challenges)
    then raise exception 'Challenge unavailable' using errcode='42501'; end if;
  settings:=assigned.challenges->(p_challenge-1);
  wanted:=(settings->>'count')::int;
  target_session:=gen_random_uuid();
  insert into mirona_v2.learning_sessions(org_id,id,student_id,lesson_version_id,activity_key,enrollment_id,class_id,scoring_version,started_at)
    values(p_org,target_session,enrollment.student_id,assigned.lesson_version_id,'local-assigned-practice',
      enrollment.id,enrollment.class_id,'local-choice-practice-v1',now());
  insert into mirona_v2.local_practice_runs values
    (p_org,target_session,enrollment.id,enrollment.class_id,p_lesson,p_revision,p_challenge);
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

commit;
