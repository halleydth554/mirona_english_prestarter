begin;

create function mirona_v2.require_verified_choice_class(p_org uuid,p_session uuid,p_version uuid) returns void
language plpgsql set search_path='' as $$
declare student uuid:=mirona_v2.actor(p_org); placement mirona_v2.enrollments; saved mirona_v2.learning_sessions;
begin
  if not mirona_v2.own_student(p_org,student) then raise exception 'Access denied' using errcode='42501'; end if;
  select e.* into placement from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=student
    and e.started_at<=now() and (e.ended_at is null or e.ended_at>now()) order by e.started_at desc limit 1;
  if not found then raise exception 'Class unavailable' using errcode='42501'; end if;
  perform 1 from mirona_v2.classes where org_id=p_org and id=placement.class_id for share;
  select s.* into saved from mirona_v2.learning_sessions s where s.org_id=p_org and s.id=p_session;
  if found then
    if saved.student_id is distinct from student or saved.class_id is distinct from placement.class_id
      or saved.enrollment_id is distinct from placement.id
      then raise exception 'Session unavailable' using errcode='42501'; end if;
    p_version:=saved.lesson_version_id;
  end if;
  if not mirona_v2.class_lesson_available(p_org,placement.class_id,p_version)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
end $$;

alter function mirona_api.start_verified_choice(uuid,uuid,uuid,text) rename to start_verified_choice_base;
alter function mirona_api.submit_verified_choice(uuid,uuid,uuid,integer,text) rename to submit_verified_choice_base;

create function mirona_api.start_verified_choice(p_org uuid,p_session uuid,p_version uuid,p_activity text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform mirona_v2.require_verified_choice_class(p_org,p_session,p_version);
  return mirona_api.start_verified_choice_base(p_org,p_session,p_version,p_activity);
end $$;

create function mirona_api.submit_verified_choice(p_org uuid,p_session uuid,p_event uuid,p_ordinal integer,p_option text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform mirona_v2.require_verified_choice_class(p_org,p_session,null);
  return mirona_api.submit_verified_choice_base(p_org,p_session,p_event,p_ordinal,p_option);
end $$;

revoke all on function mirona_v2.require_verified_choice_class(uuid,uuid,uuid),
  mirona_api.start_verified_choice_base(uuid,uuid,uuid,text),
  mirona_api.submit_verified_choice_base(uuid,uuid,uuid,integer,text),
  mirona_api.start_verified_choice(uuid,uuid,uuid,text),
  mirona_api.submit_verified_choice(uuid,uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function mirona_api.start_verified_choice(uuid,uuid,uuid,text),
  mirona_api.submit_verified_choice(uuid,uuid,uuid,integer,text) to authenticated;

commit;
