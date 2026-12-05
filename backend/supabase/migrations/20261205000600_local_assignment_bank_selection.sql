begin;

create function mirona_v2.assignment_bank_items(p_org uuid,p_version uuid,p_exercise text)
returns table(id uuid,payload jsonb) language sql stable set search_path='' as $$
  select q.id,q.payload from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
    on q.org_id=lq.org_id and q.id=lq.question_version_id
  join mirona_v2.beta_reviewed_exercises e on e.org_id=lq.org_id and e.version_id=lq.lesson_version_id and e.exercise=q.registry_key
  where lq.org_id=p_org and lq.lesson_version_id=p_version and q.registry_key=p_exercise
    and q.status='published' and length(q.payload->>'contentKey')>0
    and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload)
    and ((e.exercise not in ('listen-and-choose','listen-and-count','listen-and-do')
      and coalesce(q.payload#>>'{audio,required}','false')='false') or
      ((select count(*) from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=p_version and a.audio_id=q.payload#>>'{audio,id}'
          and a.status='approved' and m.status='approved' and m.kind='audio' and a.speed in ('normal','slow'))=2))
$$;

create function mirona_api.assignment_bank_questions(p_org uuid,p_class uuid,p_version uuid,p_exercise text,
  p_offset integer default 0,p_selected uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.local_assignment_ready(p_org,p_version)
    then raise exception 'Question bank unavailable' using errcode='42501'; end if;
  if p_offset is null or p_offset<0 or cardinality(p_selected)>100
    then raise exception 'Invalid question bank request' using errcode='22023'; end if;

  return (select coalesce(jsonb_agg(jsonb_build_object('id',q.id,
    'prompt',case when jsonb_typeof(q.payload->'prompt')='string' then q.payload->>'prompt'
      else concat_ws(' ',q.payload#>>'{prompt,instruction}',q.payload#>>'{prompt,text}') end,
    'options',(select jsonb_agg(jsonb_build_object('id',opt->>'id','label',opt->>'label') order by ord)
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

alter function mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) rename to beta_save_assignment_legacy;
revoke all on function mirona_api.beta_save_assignment_legacy(uuid,uuid,uuid,int,jsonb,boolean)
  from public,anon,authenticated,service_role;

create function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare reduced jsonb; saved_revision int; challenge jsonb; matched int; distinct_content int;
begin
  if jsonb_typeof(p_challenges) is distinct from 'array' then
    raise exception 'Invalid challenges' using errcode='22023'; end if;
  if not exists (select from jsonb_array_elements(p_challenges) c where jsonb_typeof(c)='object' and c ? 'question_ids') then
    return mirona_api.beta_save_assignment_legacy(p_org,p_class,p_version,p_expected,p_challenges,p_publish);
  end if;
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.local_assignment_ready(p_org,p_version)
    then raise exception 'Question selection unavailable' using errcode='42501'; end if;
  select jsonb_agg(case when jsonb_typeof(c)='object' then c-'question_ids' else c end order by ord)
    into reduced from jsonb_array_elements(p_challenges) with ordinality parts(c,ord);
  -- Reuse class locking, optimistic revisions and count checks before storing exact selections.
  saved_revision:=mirona_api.beta_save_assignment_legacy(p_org,p_class,p_version,p_expected,reduced,p_publish);
  for challenge in select c from jsonb_array_elements(p_challenges) c where c ? 'question_ids' loop
    if jsonb_typeof(challenge->'question_ids') is distinct from 'array' then
      raise exception 'Invalid question selection' using errcode='22023'; end if;
    if jsonb_array_length(challenge->'question_ids')<>(challenge->>'count')::int then
      raise exception 'Question selection does not match the count' using errcode='22023'; end if;
    select count(distinct q.id),count(distinct q.payload->>'contentKey') into matched,distinct_content
    from jsonb_array_elements_text(challenge->'question_ids') selected(id)
    join mirona_v2.assignment_bank_items(p_org,p_version,challenge->>'exercise') q on q.id::text=selected.id;
    if matched<>(challenge->>'count')::int or distinct_content<>matched then
      raise exception 'Selected questions are unavailable or repeated' using errcode='22023'; end if;
  end loop;
  update mirona_v2.beta_assignment_versions set challenges=p_challenges
    where org_id=p_org and class_id=p_class and lesson_version_id=p_version and revision=saved_revision;
  return saved_revision;
end $$;

revoke all on function mirona_v2.assignment_bank_items(uuid,uuid,text),
  mirona_api.assignment_bank_questions(uuid,uuid,uuid,text,integer,uuid[]),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function mirona_api.assignment_bank_questions(uuid,uuid,uuid,text,integer,uuid[]),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) to authenticated;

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
  if settings ? 'question_ids' then
    insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
      select p_org,target_session,selected.ordinal,assigned.lesson_version_id,q.id
      from jsonb_array_elements_text(settings->'question_ids') with ordinality selected(id,ordinal)
      join mirona_v2.assignment_bank_items(p_org,assigned.lesson_version_id,settings->>'exercise') q on q.id::text=selected.id;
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
