begin;

create or replace function mirona_v2.released_reading(p_org uuid,p_version uuid) returns jsonb
language sql stable set search_path = ''
as $$
  with reading as (
    select i.stable_key, v.content,
      row_number() over (order by case when i.kind='vocabulary' then 0 else 1 end,
        case when v.content->>'order' ~ '^[0-9]{1,4}$' then (v.content->>'order')::integer else 9999 end,
        i.stable_key) as position
    from mirona_v2.lesson_learning_items li
    join mirona_v2.learning_item_versions v on v.org_id=li.org_id and v.id=li.item_version_id
    join mirona_v2.learning_items i on i.org_id=v.org_id and i.id=v.item_id
    where li.org_id=p_org and li.lesson_version_id=p_version and v.status='published' and i.locale='en-US'
      and jsonb_typeof(v.content->'text')='string' and length(v.content->>'text') between 1 and 512
  )
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',r.stable_key,'text',r.content->>'text',
    'example',r.content->>'example','explore',case when r.position=1 then (
      select a.configuration from mirona_v2.activities a
      where a.org_id=p_org and a.lesson_version_id=p_version and a.registry_key='explore'
        and a.activity_key='explore' and a.configuration->>'schema'='mirona-explore-1'
    ) end)) order by r.position),'[]'::jsonb) from reading r
$$;

commit;
