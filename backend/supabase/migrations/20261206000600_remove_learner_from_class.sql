begin;

create function mirona_api.remove_student_from_class(p_org uuid,p_class uuid,p_enrollment uuid)
returns void language plpgsql security definer set search_path='' as $$
declare learner uuid;
begin
  if not mirona_v2.admin_grant(p_org,'roster:write') then
    raise exception 'Access denied' using errcode='42501';
  end if;

  -- Lock the learner in the same order as place_student, then recheck this enrollment.
  select s.id into learner from mirona_v2.students s join mirona_v2.enrollments e
    on e.org_id=s.org_id and e.student_id=s.id
    where e.org_id=p_org and e.class_id=p_class and e.id=p_enrollment
    for update of s;
  if learner is null then raise exception 'Enrollment unavailable' using errcode='22023'; end if;

  update mirona_v2.enrollments set ended_at=now()
    where org_id=p_org and class_id=p_class and id=p_enrollment
      and started_at<=now() and (ended_at is null or ended_at>now());
  if not found then raise exception 'Enrollment changed' using errcode='40001'; end if;

  update mirona_v2.student_devices set revoked_at=now()
    where org_id=p_org and enrollment_id=p_enrollment and revoked_at is null;
  perform mirona_v2.record_event(p_org,'enrollment_removed','student',learner);
end $$;

revoke all on function mirona_api.remove_student_from_class(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function mirona_api.remove_student_from_class(uuid,uuid,uuid) to authenticated;

commit;
