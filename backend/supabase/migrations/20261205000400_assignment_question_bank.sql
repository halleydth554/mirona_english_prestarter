begin;

create function mirona_api.submit_assignment_question(
  p_org uuid, p_version uuid, p_prompt text, p_options text[], p_correct integer
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare question_id uuid := gen_random_uuid(); question_version uuid;
begin
  if not mirona_v2.admin_grant(p_org, 'content:edit') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_prompt is null or length(btrim(p_prompt)) not between 1 and 480
    or p_options is null or array_ndims(p_options) is distinct from 1
    or cardinality(p_options) <> 4 or p_correct is null or p_correct not between 1 and 4
    or exists (select from unnest(p_options) label where label is null or length(btrim(label)) not between 1 and 160)
    or (select count(distinct lower(btrim(label))) from unnest(p_options) label) <> 4 then
    raise exception 'Invalid question' using errcode = '22023';
  end if;
  if not exists (select from mirona_v2.lessons l join mirona_v2.beta_reviewed_lessons r
    on r.org_id=l.org_id and r.version_id=l.live_version_id where l.org_id=p_org and r.version_id=p_version and r.student_release) then
    raise exception 'Lesson version unavailable' using errcode = '22023';
  end if;

  insert into mirona_v2.questions(org_id,id,external_key) values(p_org,question_id,question_id::text);
  insert into mirona_v2.question_versions(org_id,question_id,version,status,registry_key,skill_key,difficulty,payload)
    values (p_org,question_id,1,'in_review','choice','lesson-comprehension','starter',jsonb_build_object(
      'targetVersion',p_version,'contentKey',question_id::text,'prompt',btrim(p_prompt),'correctOption',p_correct::text,
      'options',(select jsonb_agg(jsonb_build_object('id',position::text,'label',btrim(label)) order by position)
        from unnest(p_options) with ordinality as options(label,position)))) returning id into question_version;
  perform mirona_v2.record_event(p_org,'assignment_question_submitted','question_version',question_version);
  return question_version;
end $$;

create function mirona_api.publish_assignment_question(p_org uuid, p_question uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare target uuid;
begin
  if not (mirona_v2.admin_grant(p_org, 'content:review') and mirona_v2.admin_grant(p_org, 'content:publish')) then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select r.version_id into target
    from mirona_v2.question_versions q join mirona_v2.beta_reviewed_lessons r
      on r.org_id=q.org_id and r.version_id::text=q.payload->>'targetVersion'
    join mirona_v2.lessons l on l.org_id=r.org_id and l.live_version_id=r.version_id
    where q.org_id=p_org and q.id=p_question and q.status='in_review' and q.registry_key='choice' and r.student_release
    for update of q,l;
  if not found then raise exception 'Question or lesson version unavailable' using errcode = '22023'; end if;

  update mirona_v2.question_versions set status='published' where org_id=p_org and id=p_question;
  insert into mirona_v2.lesson_questions(org_id,lesson_version_id,question_version_id) values(p_org,target,p_question);
  insert into mirona_v2.beta_reviewed_exercises(org_id,version_id,exercise) values(p_org,target,'choice') on conflict do nothing;
  perform mirona_v2.record_event(p_org,'assignment_question_published','question_version',p_question);
end $$;

revoke all on function mirona_api.submit_assignment_question(uuid,uuid,text,text[],integer),
  mirona_api.publish_assignment_question(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function mirona_api.submit_assignment_question(uuid,uuid,text,text[],integer),
  mirona_api.publish_assignment_question(uuid,uuid) to authenticated;

commit;
