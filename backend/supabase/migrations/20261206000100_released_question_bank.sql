begin;

create or replace function mirona_v2.assignment_bank_items(p_org uuid,p_version uuid,p_exercise text)
returns table(id uuid,payload jsonb) language sql stable set search_path='' as $$
  select q.id,q.payload from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
    on q.org_id=lq.org_id and q.id=lq.question_version_id
  join mirona_v2.beta_reviewed_exercises e on e.org_id=lq.org_id and e.version_id=lq.lesson_version_id and e.exercise=q.registry_key
  where lq.org_id=p_org and lq.lesson_version_id=p_version and q.registry_key=p_exercise
    and q.status='published' and length(q.payload->>'contentKey')>0
    and ((exists(select 1 from mirona_v2.environment where singleton and name='local')
      and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload))
      or (q.payload->>'targetVersion'=p_version::text and (
        (q.registry_key='choice' and mirona_v2.local_assignment_question(q.registry_key,p_version,q.payload))
        or q.payload->>'contract'='released-bank-single-choice-v1')))
    and ((e.exercise not in ('listen-and-choose','listen-and-count','listen-and-do')
      and coalesce(q.payload#>>'{audio,required}','false')='false') or
      ((select count(*) from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=p_version and a.audio_id=q.payload#>>'{audio,id}'
          and a.status='approved' and m.status='approved' and m.kind='audio' and a.speed in ('normal','slow'))=2))
$$;

create or replace function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select base.data || jsonb_build_object(
    'can_publish',mirona_v2.local_assignment_ready(p_org,p_version) and base.data->'available'<>'{}'::jsonb,
    'can_select_questions',mirona_v2.staff_assignment_bank_enabled(p_org,p_version)
      and (mirona_v2.local_assignment_ready(p_org,p_version) or exists(
        select 1 from jsonb_object_keys(base.data->'available') exercises(exercise)
        cross join lateral mirona_v2.assignment_bank_items(p_org,p_version,exercises.exercise))))
  from (select mirona_api.beta_assignment_editor_base(p_org,p_class,p_version) data) base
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

commit;
