begin;
create table mirona_v2.local_review_versions (
  org_id uuid, version_id uuid, content_key text not null,
  primary key(org_id,version_id),
  foreign key(org_id,version_id) references mirona_v2.beta_reviewed_lessons(org_id,version_id)
);
alter table mirona_v2.local_review_versions enable row level security;
revoke all on mirona_v2.local_review_versions from public,anon,authenticated,service_role;

create table mirona_v2.local_practice_runs (
  org_id uuid, session_id uuid, enrollment_id uuid, class_id uuid, lesson_id uuid,
  assignment_revision int, challenge int check(challenge between 1 and 32),
  primary key(org_id,session_id),
  unique(org_id,enrollment_id,lesson_id,assignment_revision,challenge),
  foreign key(org_id,session_id) references mirona_v2.learning_sessions(org_id,id),
  foreign key(org_id,enrollment_id) references mirona_v2.enrollments(org_id,id),
  foreign key(org_id,class_id,lesson_id,assignment_revision)
    references mirona_v2.beta_assignment_versions(org_id,class_id,lesson_id,revision)
);
alter table mirona_v2.local_practice_runs enable row level security;
revoke all on mirona_v2.local_practice_runs from public,anon,authenticated,service_role;

create function mirona_v2.local_review_enabled(p_org uuid,p_version uuid) returns boolean
language sql stable set search_path=''
as $$
  select exists(select 1 from mirona_v2.environment where singleton and name='local')
    and exists(select 1 from mirona_v2.local_review_versions
      where org_id=p_org and version_id=p_version)
$$;

alter function mirona_api.beta_worlds(uuid) rename to beta_worlds_base;
revoke all on function mirona_api.beta_worlds_base(uuid) from public,anon,authenticated,service_role;
create function mirona_api.beta_worlds(p_org uuid) returns jsonb
language sql stable security definer set search_path=''
as $$
  select coalesce(jsonb_agg(w.value ||
    case when rv.content_key is not null then jsonb_build_object('local_review_key',rv.content_key) else '{}'::jsonb end
    order by w.ordinality),'[]'::jsonb)
  from jsonb_array_elements(mirona_api.beta_worlds_base(p_org)) with ordinality w
  left join mirona_v2.local_review_versions rv on rv.org_id=p_org
    and rv.version_id=(w.value->>'version_id')::uuid
    and mirona_v2.local_review_enabled(rv.org_id,rv.version_id)
$$;

alter function mirona_api.beta_assignment_editor(uuid,uuid,uuid) rename to beta_assignment_editor_base;
revoke all on function mirona_api.beta_assignment_editor_base(uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path=''
as $$
  select base.data || jsonb_build_object('can_publish',mirona_v2.local_review_enabled(p_org,p_version)
    and base.data->'available'<>'{}'::jsonb)
  from (select mirona_api.beta_assignment_editor_base(p_org,p_class,p_version) data) base
$$;

alter function mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) rename to beta_save_assignment_draft;
revoke all on function mirona_api.beta_save_assignment_draft(uuid,uuid,uuid,int,jsonb,boolean) from public,anon,authenticated,service_role;
create function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path=''
as $$
declare new_revision int; target_lesson uuid;
begin
  if p_publish is null or (p_publish and not mirona_v2.local_review_enabled(p_org,p_version))
    then raise exception 'Publishing not enabled' using errcode='42501'; end if;
  new_revision:=mirona_api.beta_save_assignment_draft(p_org,p_class,p_version,p_expected,p_challenges,false);
  if p_publish then
    update mirona_v2.beta_assignment_versions set published=true
    where org_id=p_org and class_id=p_class and lesson_version_id=p_version and revision=new_revision
    returning lesson_id into strict target_lesson;
    perform mirona_v2.record_event(p_org,'local_practice_published','lesson',target_lesson);
  end if;
  return new_revision;
end $$;

create function mirona_v2.local_practice_enrollment(p_org uuid) returns mirona_v2.enrollments
language plpgsql stable set search_path=''
as $$
declare current_enrollment mirona_v2.enrollments;
begin
  if exists(select 1 from mirona_v2.environment where singleton and name='local') then
    select e.* into current_enrollment
    from mirona_v2.student_devices d join mirona_v2.current_student_enrollments() e
      on e.org_id=d.org_id and e.id=d.enrollment_id
    where d.org_id=p_org and d.session_id::text=auth.jwt()->>'session_id'
      and d.revoked_at is null and d.session_expires_at>now() and mirona_v2.own_student(p_org,d.student_id);
  end if;
  if current_enrollment.id is null then raise exception 'School practice unavailable' using errcode='42501'; end if;
  return current_enrollment;
end $$;

create function mirona_api.local_assigned_challenges(p_org uuid,p_lesson uuid) returns jsonb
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
      and mirona_v2.local_review_enabled(a.org_id,a.lesson_version_id)
      and (a.revision=(select max(newer.revision) from mirona_v2.beta_assignment_versions newer
        where newer.org_id=a.org_id and newer.class_id=a.class_id and newer.lesson_id=a.lesson_id and newer.published)
        or (s.id is not null and s.completed_at is null)));
end $$;

create function mirona_v2.local_practice_state(p_org uuid,p_session uuid) returns jsonb
language sql stable set search_path=''
as $$
  select jsonb_build_object('session_id',s.id,'completed',s.completed_at is not null,
    'answered',stats.answered,'first_correct',stats.first_correct,'attempts',stats.attempts,'total',plan.total,
    'question',case when pending.ordinal is not null then jsonb_build_object('ordinal',pending.ordinal,
      'prompt',pending.payload->'prompt','visual',pending.payload->'visual',
      'options',(select jsonb_agg(opt order by md5(s.id::text||pending.ordinal::text||(opt->>'id')))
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

create function mirona_api.open_local_practice(p_org uuid,p_lesson uuid,p_revision int,p_challenge int) returns jsonb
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
  if not found or assigned.revision is distinct from p_revision or not mirona_v2.local_review_enabled(p_org,assigned.lesson_version_id)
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
  insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
    select p_org,target_session,row_number() over(order by random()),assigned.lesson_version_id,picked.id
    from (select eligible.id from (
      select distinct on (q.payload->>'contentKey') q.id
      from mirona_v2.lesson_questions lq join mirona_v2.question_versions q on q.org_id=lq.org_id and q.id=lq.question_version_id
      where lq.org_id=p_org and lq.lesson_version_id=assigned.lesson_version_id and q.registry_key=settings->>'exercise'
        and q.status='published' and q.payload->>'contract'='local-single-choice-v1'
      order by q.payload->>'contentKey',random()
    ) eligible order by random() limit wanted) picked;
  get diagnostics inserted=row_count;
  if inserted<>wanted then raise exception 'Question bank unavailable' using errcode='22023'; end if;
  return mirona_v2.local_practice_state(p_org,target_session);
end $$;

create function mirona_api.answer_local_practice(p_org uuid,p_session uuid,p_event uuid,p_ordinal int,p_option text) returns jsonb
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

create function mirona_api.local_create_class(p_org uuid,p_title text,p_code text) returns uuid
language plpgsql security definer set search_path=''
as $$
declare group_id uuid;
begin
  if not (exists(select 1 from mirona_v2.environment where singleton and name='local')
    and mirona_v2.admin_grant(p_org,'roster:write')) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 80 or p_code is null
    or upper(btrim(p_code)) !~ '^[A-Z0-9-]{1,16}$' then raise exception 'Invalid class' using errcode='22023'; end if;
  insert into mirona_v2.classes(org_id,title,code) values(p_org,btrim(p_title),upper(btrim(p_code))) returning id into group_id;
  perform mirona_v2.record_event(p_org,'local_class_created','class',group_id);
  return group_id;
end $$;

revoke all on function mirona_v2.local_review_enabled(uuid,uuid),mirona_v2.local_practice_enrollment(uuid),
  mirona_v2.local_practice_state(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function mirona_api.beta_worlds(uuid),mirona_api.beta_assignment_editor(uuid,uuid,uuid),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean),mirona_api.local_assigned_challenges(uuid,uuid),
  mirona_api.open_local_practice(uuid,uuid,int,int),mirona_api.answer_local_practice(uuid,uuid,uuid,int,text),
  mirona_api.local_create_class(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function mirona_api.beta_worlds(uuid),mirona_api.beta_assignment_editor(uuid,uuid,uuid),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean),mirona_api.local_assigned_challenges(uuid,uuid),
  mirona_api.open_local_practice(uuid,uuid,int,int),mirona_api.answer_local_practice(uuid,uuid,uuid,int,text),
  mirona_api.local_create_class(uuid,text,text) to authenticated;

create or replace function mirona_api.beta_results(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'reports:export'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc,x.session_id),'[]'::jsonb) from (
    select s.id as session_id,p.display_name,v.title as lesson,s.started_at,s.completed_at,
      max(run.assignment_revision) as assignment_revision,max(run.challenge) as challenge,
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


commit;
