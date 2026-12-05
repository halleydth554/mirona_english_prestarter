begin;

-- Staff can prepare exact drafts from the approved hosted bank. Playback keeps its existing gate.
create function mirona_v2.staff_assignment_bank_enabled(p_org uuid,p_version uuid) returns boolean
language sql stable set search_path='' as $$
  select mirona_v2.local_assignment_ready(p_org,p_version) or exists(
    select 1 from mirona_v2.environment where singleton and name='staging'
      and exists(select 1 from mirona_v2.beta_reviewed_lessons r
        join mirona_v2.lessons l on l.org_id=r.org_id and l.live_version_id=r.version_id
        where r.org_id=p_org and r.version_id=p_version and r.student_release))
$$;

revoke all on function mirona_v2.staff_assignment_bank_enabled(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select base.data || jsonb_build_object(
    'can_publish',mirona_v2.local_assignment_ready(p_org,p_version) and base.data->'available'<>'{}'::jsonb,
    'can_select_questions',mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
      and (mirona_v2.local_assignment_ready(p_org,p_version) or exists(
        select 1 from mirona_v2.assignment_bank_items(p_org,p_version,'choice'))))
  from (select mirona_api.beta_assignment_editor_base(p_org,p_class,p_version) data) base
$$;

create or replace function mirona_v2.assignment_bank_items(p_org uuid,p_version uuid,p_exercise text)
returns table(id uuid,payload jsonb) language sql stable set search_path='' as $$
  select q.id,q.payload from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
    on q.org_id=lq.org_id and q.id=lq.question_version_id
  join mirona_v2.beta_reviewed_exercises e on e.org_id=lq.org_id and e.version_id=lq.lesson_version_id and e.exercise=q.registry_key
  where lq.org_id=p_org and lq.lesson_version_id=p_version and q.registry_key=p_exercise
    and q.status='published' and length(q.payload->>'contentKey')>0
    and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload)
    and (exists(select 1 from mirona_v2.environment where singleton and name='local')
      or (q.registry_key='choice' and q.payload->>'targetVersion'=p_version::text))
    and ((e.exercise not in ('listen-and-choose','listen-and-count','listen-and-do')
      and coalesce(q.payload#>>'{audio,required}','false')='false') or
      ((select count(*) from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=p_version and a.audio_id=q.payload#>>'{audio,id}'
          and a.status='approved' and m.status='approved' and m.kind='audio' and a.speed in ('normal','slow'))=2))
$$;

create or replace function mirona_api.assignment_bank_questions(p_org uuid,p_class uuid,p_version uuid,p_exercise text,
  p_offset integer default 0,p_selected uuid[] default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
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

create or replace function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path='' as $$
declare reduced jsonb; saved_revision int; challenge jsonb; matched int; distinct_content int;
begin
  if jsonb_typeof(p_challenges) is distinct from 'array' then
    raise exception 'Invalid challenges' using errcode='22023'; end if;
  if not exists (select from jsonb_array_elements(p_challenges) c where jsonb_typeof(c)='object' and c ? 'question_ids') then
    return mirona_api.beta_save_assignment_legacy(p_org,p_class,p_version,p_expected,p_challenges,p_publish);
  end if;
  if not mirona_v2.teacher_class(p_org,p_class) or not mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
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

commit;
