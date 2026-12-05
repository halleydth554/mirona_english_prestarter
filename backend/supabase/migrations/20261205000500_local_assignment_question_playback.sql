begin;

-- Keep assignment playback inside the local acceptance environment until release is approved.
create function mirona_v2.local_assignment_question(p_exercise text,p_version uuid,p_payload jsonb) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(p_payload->>'contract'='local-single-choice-v1' or
    (p_exercise='choice' and p_payload->>'targetVersion'=p_version::text
      and jsonb_typeof(p_payload->'prompt')='string' and jsonb_typeof(p_payload->'options')='array'
      and p_payload->>'correctOption' in ('1','2','3','4')), false)
$$;

create function mirona_v2.local_assignment_ready(p_org uuid,p_version uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from mirona_v2.environment where singleton and name='local')
    and (mirona_v2.local_review_enabled(p_org,p_version) or exists(
      select 1 from mirona_v2.beta_reviewed_lessons r join mirona_v2.lessons l
        on l.org_id=r.org_id and l.live_version_id=r.version_id
      join mirona_v2.lesson_questions lq on lq.org_id=r.org_id and lq.lesson_version_id=r.version_id
      join mirona_v2.question_versions q on q.org_id=lq.org_id and q.id=lq.question_version_id
      where r.org_id=p_org and r.version_id=p_version and r.student_release and q.status='published'
        and q.registry_key='choice' and q.payload->>'targetVersion'=p_version::text
        and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload)))
$$;

create function mirona_api.preview_assignment_questions(p_org uuid,p_class uuid,p_version uuid,p_count integer) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.local_assignment_ready(p_org,p_version)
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

revoke all on function mirona_v2.local_assignment_question(text,uuid,jsonb),mirona_v2.local_assignment_ready(uuid,uuid),
  mirona_api.preview_assignment_questions(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function mirona_api.preview_assignment_questions(uuid,uuid,uuid,integer) to authenticated;

create or replace function mirona_v2.beta_eligible_counts(p_org uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(exercise,n),'{}'::jsonb) from (
    select e.exercise,count(distinct q.payload->>'contentKey') n from mirona_v2.beta_reviewed_exercises e
    join mirona_v2.lesson_questions lq on lq.org_id=e.org_id and lq.lesson_version_id=e.version_id
    join mirona_v2.question_versions q on q.org_id=lq.org_id and q.id=lq.question_version_id and q.registry_key=e.exercise
    where e.org_id=p_org and e.version_id=p_version and q.status='published' and length(q.payload->>'contentKey')>0
    and (not mirona_v2.local_assignment_ready(p_org,p_version)
      or mirona_v2.local_assignment_question(q.registry_key, lq.lesson_version_id, q.payload))
    and ((e.exercise not in ('listen-and-choose','listen-and-count','listen-and-do') and
      coalesce(q.payload#>>'{audio,required}','false')='false') or
      ((select count(*) from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=p_version and a.audio_id=q.payload#>>'{audio,id}'
          and a.status='approved' and m.status='approved' and m.kind='audio' and a.speed in ('normal','slow'))=2))
    group by e.exercise
  ) counts
$$;

create or replace function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path=''
as $$
  select base.data || jsonb_build_object('can_publish',mirona_v2.local_assignment_ready(p_org,p_version)
    and base.data->'available'<>'{}'::jsonb)
  from (select mirona_api.beta_assignment_editor_base(p_org,p_class,p_version) data) base
$$;

create or replace function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path=''
as $$
declare new_revision int; target_lesson uuid;
begin
  if p_publish is null or (p_publish and not mirona_v2.local_assignment_ready(p_org,p_version))
    then raise exception 'Publishing not enabled' using errcode='42501'; end if;
  new_revision:=mirona_api.beta_save_assignment_draft(p_org,p_class,p_version,p_expected,p_challenges,false);
  if p_publish then
    insert into mirona_v2.activities(org_id,lesson_version_id,activity_key,registry_key,display_order)
      values(p_org,p_version,'local-assigned-practice','local-choice-practice',1) on conflict do nothing;
    update mirona_v2.beta_assignment_versions set published=true
    where org_id=p_org and class_id=p_class and lesson_version_id=p_version and revision=new_revision
    returning lesson_id into strict target_lesson;
    perform mirona_v2.record_event(p_org,'local_practice_published','lesson',target_lesson);
  end if;
  return new_revision;
end $$;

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
      and mirona_v2.local_assignment_ready(a.org_id,a.lesson_version_id)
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
  if not found or assigned.revision is distinct from p_revision or not mirona_v2.local_assignment_ready(p_org,assigned.lesson_version_id)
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
        and q.status='published' and mirona_v2.local_assignment_question(q.registry_key,lq.lesson_version_id,q.payload)
      order by q.payload->>'contentKey',random()
    ) eligible order by random() limit wanted) picked;
  get diagnostics inserted=row_count;
  if inserted<>wanted then raise exception 'Question bank unavailable' using errcode='22023'; end if;
  return mirona_v2.local_practice_state(p_org,target_session);
end $$;

commit;
