begin;

create or replace function mirona_api.release_lesson(p_org uuid,p_version uuid,p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v mirona_v2.lesson_versions; previous uuid; permission text;
begin
  permission := case p_action when 'submit' then 'content:edit' when 'return' then 'content:review'
    when 'publish' then 'content:publish' when 'archive' then 'content:publish' when 'republish' then 'content:publish' else null end;
  if permission is null or not mirona_v2.admin_grant(p_org,permission) then raise exception 'Access denied' using errcode='42501'; end if;
  select v1.* into v from mirona_v2.lesson_versions v1 where v1.org_id=p_org and v1.id=p_version;
  if not found then raise exception 'Version unavailable' using errcode='22023'; end if;
  select l.live_version_id into previous from mirona_v2.lessons l where l.org_id=p_org and l.id=v.lesson_id for update;
  select v1.* into v from mirona_v2.lesson_versions v1 where v1.org_id=p_org and v1.id=p_version for update;
  if p_action='republish' then
    if v.status<>'archived' then raise exception 'Version is no longer archived' using errcode='22023'; end if;
    if previous is not null then raise exception 'Another version is active' using errcode='22023'; end if;
    if not mirona_v2.lesson_has_release_history(p_org,p_version) then
      raise exception 'No release history for this version' using errcode='22023'; end if;
  end if;
  if p_action='submit' and v.status='draft' then
    update mirona_v2.lesson_versions set status='in_review' where org_id=p_org and id=p_version;
  elsif p_action='return' and v.status='in_review' then
    update mirona_v2.lesson_versions set status='draft' where org_id=p_org and id=p_version;
  elsif (p_action='publish' and v.status='in_review') or
    p_action='republish' then
    if length(btrim(v.title)) not between 1 and 80 or length(btrim(v.summary)) not between 1 and 400
      or not exists(select 1 from mirona_v2.lesson_placements lp where lp.org_id=p_org and lp.lesson_id=v.lesson_id)
      or not exists(select 1 from mirona_v2.activities a where a.org_id=p_org and a.lesson_version_id=v.id)
      or exists(select 1 from mirona_v2.activities a where a.org_id=p_org and a.lesson_version_id=v.id
        and a.registry_key not in ('explore','choice')
        and not (p_action='republish' and a.activity_key='local-assigned-practice' and a.registry_key='local-choice-practice'
          and exists(select 1 from mirona_v2.environment e where e.singleton and (
            e.name='local' or (e.name='staging' and exists(select 1 from mirona_v2.beta_reviewed_lessons r
              where r.org_id=p_org and r.version_id=v.id and r.student_release))))))
      or exists(select 1 from mirona_v2.activities a where a.org_id=p_org and a.lesson_version_id=v.id and a.registry_key='choice'
        and not exists(select 1 from mirona_v2.lesson_questions lq where lq.org_id=p_org and lq.lesson_version_id=v.id))
      or exists(select 1 from mirona_v2.lesson_media lm join mirona_v2.media_assets m on m.org_id=lm.org_id and m.id=lm.asset_id
        where lm.org_id=p_org and lm.lesson_version_id=v.id and (m.status<>'approved' or m.bucket<>'mirona-approved-v2' or btrim(m.license)=''))
      or exists(select 1 from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=v.id and (a.status<>'approved' or m.status<>'approved'
          or m.bucket<>'mirona-approved-v2' or m.kind<>'audio' or btrim(m.license)=''))
      or exists(select 1 from mirona_v2.lesson_learning_items li join mirona_v2.learning_item_versions it on it.org_id=li.org_id
        and it.id=li.item_version_id where li.org_id=p_org and li.lesson_version_id=v.id and it.status<>'published')
      or exists(select 1 from mirona_v2.lesson_questions lq join mirona_v2.question_versions q
        on q.org_id=lq.org_id and q.id=lq.question_version_id where lq.org_id=p_org and lq.lesson_version_id=v.id and q.status<>'published')
      then raise exception 'Review required before publishing' using errcode='22023'; end if;
    if previous is not null then
      update mirona_v2.lesson_versions set status='archived' where org_id=p_org and id=previous;
      insert into mirona_v2.lesson_publications(org_id,lesson_version_id,action,actor_id)
        values(p_org,previous,'superseded',mirona_v2.actor(p_org));
    end if;
    update mirona_v2.lessons set live_version_id=p_version where org_id=p_org and id=v.lesson_id;
    update mirona_v2.lesson_versions set status='published' where org_id=p_org and id=p_version;
    insert into mirona_v2.lesson_publications(org_id,lesson_version_id,action,actor_id)
      values(p_org,p_version,'published',mirona_v2.actor(p_org));
  elsif p_action='archive' and v.status='published' and previous=p_version then
    update mirona_v2.lesson_versions set status='archived' where org_id=p_org and id=p_version;
    update mirona_v2.lessons set live_version_id=null where org_id=p_org and id=v.lesson_id;
    insert into mirona_v2.lesson_publications(org_id,lesson_version_id,action,actor_id)
      values(p_org,p_version,'archived',mirona_v2.actor(p_org));
  else
    raise exception 'Transition unavailable' using errcode='22023';
  end if;
  perform mirona_v2.record_event(p_org,'lesson_'||p_action,'lesson_version',p_version);
end $$;

commit;
