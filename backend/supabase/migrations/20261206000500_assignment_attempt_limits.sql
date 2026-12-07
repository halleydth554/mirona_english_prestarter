begin;

alter table mirona_v2.local_practice_runs add column attempt_no bigint not null default 1 check (attempt_no > 0);
-- The original unique constraint allowed one run per challenge.
do $$
declare old_constraint name;
begin
  select conname into strict old_constraint from pg_constraint
    where conrelid='mirona_v2.local_practice_runs'::regclass and contype='u' and cardinality(conkey)=5;
  execute format('alter table mirona_v2.local_practice_runs drop constraint %I',old_constraint);
end $$;
alter table mirona_v2.local_practice_runs add constraint practice_run_attempt_unique
  unique(org_id,enrollment_id,lesson_id,assignment_revision,challenge,attempt_no);

alter function mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) rename to beta_save_assignment_before_attempt_limit;
revoke all on function mirona_api.beta_save_assignment_before_attempt_limit(uuid,uuid,uuid,int,jsonb,boolean)
  from public,anon,authenticated,service_role;

create function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare challenge jsonb; reduced jsonb; saved_revision int;
begin
  if jsonb_typeof(p_challenges) is distinct from 'array' or jsonb_array_length(p_challenges) not between 1 and 32 then
    raise exception 'Invalid challenges' using errcode='22023';
  end if;
  for challenge in select value from jsonb_array_elements(p_challenges) loop
    if jsonb_typeof(challenge) is distinct from 'object' then
      raise exception 'Invalid challenge' using errcode='22023';
    end if;
    if challenge ? 'attempt_limit' and challenge->'attempt_limit' <> 'null'::jsonb then
      if jsonb_typeof(challenge->'attempt_limit') is distinct from 'number' or
        challenge->>'attempt_limit' !~ '^[1-9][0-9]{0,9}$' then
        raise exception 'Invalid attempt limit' using errcode='22023';
      end if;
      if (challenge->>'attempt_limit')::bigint > 2147483647 then
        raise exception 'Invalid attempt limit' using errcode='22023';
      end if;
    end if;
  end loop;
  select jsonb_agg(value-'attempt_limit' order by ord) into reduced
    from jsonb_array_elements(p_challenges) with ordinality steps(value,ord);
  saved_revision:=mirona_api.beta_save_assignment_before_attempt_limit(p_org,p_class,p_version,p_expected,reduced,p_publish);
  update mirona_v2.beta_assignment_versions a set challenges=p_challenges
    where a.org_id=p_org and a.class_id=p_class and a.lesson_version_id=p_version and a.revision=saved_revision;
  return saved_revision;
end $$;

create function mirona_v2.practice_attempt_limit(settings jsonb) returns bigint
language sql immutable set search_path='' as $$
  select case when settings ? 'attempt_limit' then (settings->>'attempt_limit')::bigint else 1 end
$$;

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
      and (a.revision=latest.revision or (r.session_id is not null and r.completed_at is null)));
end $$;

create function mirona_api.open_local_practice(p_org uuid,p_lesson uuid,p_revision int,p_challenge int,p_attempt bigint) returns jsonb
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
    and r.challenge=p_challenge and r.attempt_no=requested_attempt;
  if found then return mirona_v2.local_practice_state(p_org,target_session); end if;

  select a.* into assigned from mirona_v2.beta_assignment_versions a where a.org_id=p_org
    and a.class_id=enrollment.class_id and a.lesson_id=p_lesson and a.published
    order by a.revision desc limit 1;
  if not found or assigned.revision is distinct from p_revision or not mirona_v2.assignment_version_ready(p_org,assigned.lesson_version_id)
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

create or replace function mirona_api.beta_results(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'reports:export'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc,x.session_id),'[]'::jsonb) from (
    select s.id as session_id,p.display_name,v.title as lesson,s.started_at,s.completed_at,
      max(run.assignment_revision) as assignment_revision,max(run.challenge) as challenge,max(run.attempt_no) as challenge_attempt,
      count(a.id) filter(where a.attempt_ordinal>1) as retries,
      count(a.id) filter(where a.attempt_ordinal=1) as attempts,
      count(a.id) filter(where a.attempt_ordinal=1 and a.correct) as first_correct
    from mirona_v2.learning_sessions s join mirona_v2.profiles p on p.org_id=s.org_id and p.id=s.student_id
    join mirona_v2.lesson_versions v on v.org_id=s.org_id and v.id=s.lesson_version_id
    join mirona_v2.beta_reviewed_lessons b on b.org_id=v.org_id and b.version_id=v.id
    left join mirona_v2.local_practice_runs run on run.org_id=s.org_id and run.session_id=s.id
    left join mirona_v2.answer_attempts a on a.org_id=s.org_id and a.session_id=s.id
    where s.org_id=p_org and s.class_id=p_class and s.scoring_version in ('choice-v1','local-choice-practice-v1')
    group by s.org_id,s.id,p.display_name,v.title order by s.started_at desc,s.id limit 200
  ) x);
end $$;

create or replace function mirona_api.open_local_practice(p_org uuid,p_lesson uuid,p_revision int,p_challenge int) returns jsonb
language sql security definer set search_path='' as $$
  select mirona_api.open_local_practice(p_org,p_lesson,p_revision,p_challenge,null::bigint)
$$;

revoke all on function mirona_v2.practice_attempt_limit(jsonb),
  mirona_api.open_local_practice(uuid,uuid,int,int,bigint),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function mirona_api.open_local_practice(uuid,uuid,int,int,bigint),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) to authenticated;

commit;
