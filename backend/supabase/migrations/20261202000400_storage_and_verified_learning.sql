begin;
create function mirona_v2.protect_released_version() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.status in ('published','archived') then
    if tg_op='DELETE' then raise exception 'Released versions are retained' using errcode='23514'; end if;
    if (to_jsonb(old)-'status') is distinct from (to_jsonb(new)-'status')
      or new.status not in ('published','archived') or (old.status='archived' and new.status<>'archived')
      then raise exception 'Released versions are immutable' using errcode='23514'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function mirona_v2.protect_released_version() from public,anon,authenticated,service_role;
create trigger released_lesson_immutable before update or delete on mirona_v2.lesson_versions
for each row execute function mirona_v2.protect_released_version();
create trigger released_question_immutable before update or delete on mirona_v2.question_versions
for each row execute function mirona_v2.protect_released_version();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
  ('mirona-approved-v2','mirona-approved-v2',false,8388608,array['image/png','image/jpeg','image/webp','audio/mpeg','audio/wav','audio/ogg']),
  ('mirona-draft-v2','mirona-draft-v2',false,8388608,array['image/png','image/jpeg','image/webp','audio/mpeg','audio/wav','audio/ogg']),
  ('mirona-admin-v2','mirona-admin-v2',false,2097152,array['application/pdf','text/csv'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create function mirona_v2.can_download(p_bucket text,p_name text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from mirona_v2.media_assets m where m.bucket=p_bucket and m.object_key=p_name and
    ((p_bucket='mirona-draft-v2' and mirona_v2.admin_grant(m.org_id,'content:read')) or
     (p_bucket='mirona-admin-v2' and mirona_v2.admin_grant(m.org_id,'files:read')) or
     (p_bucket='mirona-approved-v2' and m.status='approved' and length(btrim(m.license))>0
      and mirona_v2.catalog_allowed(m.org_id) and exists (
        select 1 from mirona_v2.lessons l join mirona_v2.lesson_versions v
          on v.org_id=l.org_id and v.lesson_id=l.id and v.id=l.live_version_id and v.status='published'
        where l.org_id=m.org_id and
          (exists(select 1 from mirona_v2.lesson_media lm where lm.org_id=v.org_id and lm.lesson_version_id=v.id and lm.asset_id=m.id)
           or exists(select 1 from mirona_v2.audio_assets a where a.org_id=v.org_id and a.lesson_version_id=v.id
              and a.media_id=m.id and a.status='approved'))
      ))))
$$;
revoke all on function mirona_v2.can_download(text,text) from public,anon,authenticated,service_role;
grant usage on schema mirona_v2 to anon;
grant execute on function mirona_v2.can_download(text,text) to anon,authenticated;

-- Downloads only. Use authenticated Storage fetches. Listing and signed URLs for these buckets are excluded.
create policy mirona_v2_download_restrict on storage.objects as restrictive for select to anon,authenticated
using (bucket_id not in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2') or (
  storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and mirona_v2.can_download(bucket_id,name)));
create policy mirona_v2_download_allow on storage.objects for select to anon,authenticated
using (bucket_id in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2') and
  storage.allow_any_operation(array['object.get_authenticated','object.get_authenticated_info']) and mirona_v2.can_download(bucket_id,name));
create policy mirona_v2_no_client_insert on storage.objects as restrictive for insert to anon,authenticated
with check (bucket_id not in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2'));
create policy mirona_v2_no_client_update on storage.objects as restrictive for update to anon,authenticated
using (bucket_id not in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2'))
with check (bucket_id not in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2'));
create policy mirona_v2_no_client_delete on storage.objects as restrictive for delete to anon,authenticated
using (bucket_id not in ('mirona-approved-v2','mirona-draft-v2','mirona-admin-v2'));

create table mirona_v2.session_questions (
  org_id uuid, session_id uuid, ordinal integer check (ordinal>0),
  lesson_version_id uuid not null, question_version_id uuid not null,
  primary key (org_id,session_id,ordinal),
  foreign key (org_id,session_id,lesson_version_id) references mirona_v2.learning_sessions(org_id,id,lesson_version_id),
  foreign key (org_id,lesson_version_id,question_version_id)
    references mirona_v2.lesson_questions(org_id,lesson_version_id,question_version_id)
);
alter table mirona_v2.session_questions enable row level security;
revoke all on mirona_v2.session_questions from public,anon,authenticated,service_role;
alter table mirona_v2.learning_sessions add column auth_session_id uuid;

create function mirona_api.start_verified_choice(p_org uuid,p_session uuid,p_version uuid,p_activity text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare sid uuid:=mirona_v2.actor(p_org); auth_session uuid; existing mirona_v2.learning_sessions; placement mirona_v2.enrollments;
begin
  if not mirona_v2.own_student(p_org,sid) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_session is null or p_version is null or p_activity is null or length(p_activity)>80
    then raise exception 'Invalid session request' using errcode='22023'; end if;
  auth_session := (auth.jwt()->>'session_id')::uuid;
  select s.* into existing from mirona_v2.learning_sessions s where s.org_id=p_org and s.id=p_session for update;
  if not found then
    if not exists(select 1 from mirona_v2.lessons l join mirona_v2.lesson_versions v
      on v.org_id=l.org_id and v.lesson_id=l.id and v.id=l.live_version_id and v.status='published'
      join mirona_v2.activities a on a.org_id=v.org_id and a.lesson_version_id=v.id
      where l.org_id=p_org and v.id=p_version and a.activity_key=p_activity and a.registry_key='choice')
      then raise exception 'Activity unavailable' using errcode='22023'; end if;
    select e.* into placement from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=sid
      and e.started_at<=now() and (e.ended_at is null or e.ended_at>now())
      order by e.started_at desc limit 1;
    insert into mirona_v2.learning_sessions(org_id,id,student_id,lesson_version_id,activity_key,enrollment_id,class_id,
      scoring_version,started_at,auth_session_id)
      values(p_org,p_session,sid,p_version,p_activity,placement.id,placement.class_id,'choice-v1',now(),auth_session)
      on conflict (org_id,id) do nothing;
    if found then
      insert into mirona_v2.session_questions(org_id,session_id,ordinal,lesson_version_id,question_version_id)
      select p_org,p_session,row_number() over(order by q.id),p_version,q.id
        from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
          on q.org_id=lq.org_id and q.id=lq.question_version_id
        where lq.org_id=p_org and lq.lesson_version_id=p_version and q.status='published' and q.registry_key='choice'
          and jsonb_typeof(q.payload->'options')='array' and jsonb_typeof(q.payload->'prompt')='string'
          and jsonb_typeof(q.payload->'correctOption')='string' and exists(
            select 1 from jsonb_array_elements(case when jsonb_typeof(q.payload->'options')='array'
              then q.payload->'options' else '[]'::jsonb end) opt where opt->>'id'=q.payload->>'correctOption')
        order by q.id limit 20;
      if not found then raise exception 'No verified questions available' using errcode='22023'; end if;
    end if;
    select s.* into existing from mirona_v2.learning_sessions s where s.org_id=p_org and s.id=p_session for update;
  end if;
  if existing.student_id is distinct from sid or existing.auth_session_id is distinct from auth_session
    or existing.lesson_version_id is distinct from p_version or existing.activity_key is distinct from p_activity
    then raise exception 'Session unavailable' using errcode='42501'; end if;
  return (select jsonb_build_object('sessionId',p_session,'questions',jsonb_agg(jsonb_build_object(
    'ordinal',sq.ordinal,'prompt',q.payload->>'prompt','options',(
      select jsonb_agg(jsonb_build_object('id',opt->>'id','label',opt->>'label') order by pos)
        from jsonb_array_elements(q.payload->'options') with ordinality items(opt,pos)
    )) order by sq.ordinal))
    from mirona_v2.session_questions sq join mirona_v2.question_versions q on q.org_id=sq.org_id and q.id=sq.question_version_id
    where sq.org_id=p_org and sq.session_id=p_session);
end $$;

create function mirona_api.submit_verified_choice(p_org uuid,p_session uuid,p_event uuid,p_ordinal integer,p_option text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare s mirona_v2.learning_sessions; prior mirona_v2.answer_attempts; qid uuid; payload jsonb; correct_result boolean;
begin
  if p_session is null or p_event is null or p_ordinal is null or p_ordinal not between 1 and 20 or p_option is null
    or p_option !~ '^[A-Za-z0-9_-]{1,64}$' then raise exception 'Invalid response' using errcode='22023'; end if;
  select x.* into s from mirona_v2.learning_sessions x where x.org_id=p_org and x.id=p_session for update;
  if not found or not mirona_v2.own_student(p_org,s.student_id) or s.auth_session_id::text is distinct from auth.jwt()->>'session_id'
    then raise exception 'Session unavailable' using errcode='42501'; end if;
  select x.* into prior from mirona_v2.answer_attempts x where x.org_id=p_org and x.id=p_event;
  if found then
    if prior.session_id<>p_session or prior.question_ordinal<>p_ordinal or prior.selection<>to_jsonb(p_option)
      then raise exception 'Submission conflict' using errcode='23505'; end if;
    return jsonb_build_object('eventId',p_event,'correct',prior.correct);
  end if;
  if s.completed_at is not null then raise exception 'Session already complete' using errcode='23505'; end if;
  if exists(select 1 from mirona_v2.answer_attempts a where a.org_id=p_org and a.session_id=p_session
    and a.question_ordinal=p_ordinal) then raise exception 'Answer already recorded' using errcode='23505'; end if;
  select sq.question_version_id,q.payload into qid,payload from mirona_v2.session_questions sq join mirona_v2.question_versions q
    on q.org_id=sq.org_id and q.id=sq.question_version_id where sq.org_id=p_org and sq.session_id=p_session and sq.ordinal=p_ordinal;
  if not found or not exists(select 1 from jsonb_array_elements(payload->'options') opt where opt->>'id'=p_option)
    then raise exception 'Invalid response' using errcode='22023'; end if;
  correct_result := payload->>'correctOption'=p_option;
  insert into mirona_v2.answer_attempts(org_id,id,session_id,lesson_version_id,question_version_id,question_ordinal,
    attempt_ordinal,correct,selection,answered_at) values
    (p_org,p_event,p_session,s.lesson_version_id,qid,p_ordinal,1,correct_result,to_jsonb(p_option),now());
  if (select count(*) from mirona_v2.answer_attempts a where a.org_id=p_org and a.session_id=p_session) =
     (select count(*) from mirona_v2.session_questions sq where sq.org_id=p_org and sq.session_id=p_session)
    then update mirona_v2.learning_sessions set completed_at=now(),revision=revision+1 where org_id=p_org and id=p_session; end if;
  return jsonb_build_object('eventId',p_event,'correct',correct_result);
end $$;

revoke all on function mirona_api.start_verified_choice(uuid,uuid,uuid,text),
  mirona_api.submit_verified_choice(uuid,uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function mirona_api.start_verified_choice(uuid,uuid,uuid,text),
  mirona_api.submit_verified_choice(uuid,uuid,uuid,integer,text) to authenticated;
commit;
