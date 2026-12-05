begin;

create function mirona_api.class_teacher_assignments(p_org uuid, p_class uuid)
returns table(assignment_id uuid, teacher_id uuid, display_name text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org, 'roster:read') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return query
    select a.id, a.teacher_id, p.display_name
    from mirona_v2.teacher_class_assignments a
    join mirona_v2.profiles p on p.org_id = a.org_id and p.id = a.teacher_id
    where a.org_id = p_org and a.class_id = p_class
      and a.started_at <= now() and (a.ended_at is null or a.ended_at > now())
    order by p.display_name, a.id;
end $$;

create function mirona_api.change_teacher_assignment(
  p_org uuid, p_class uuid, p_assignment uuid, p_replacement uuid default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare previous_teacher uuid;
begin
  if not mirona_v2.admin_grant(p_org, 'roster:write') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  select a.teacher_id into previous_teacher
  from mirona_v2.teacher_class_assignments a
  where a.org_id = p_org and a.class_id = p_class and a.id = p_assignment
    and a.started_at <= now() and (a.ended_at is null or a.ended_at > clock_timestamp())
  for update;
  if not found then raise exception 'Assignment unavailable' using errcode = '22023'; end if;
  if previous_teacher = p_replacement then return; end if;

  update mirona_v2.teacher_class_assignments set ended_at = now()
  where org_id = p_org and id = p_assignment;
  if p_replacement is not null then
    perform mirona_api.assign_teacher(p_org, p_replacement, p_class);
  end if;
  perform mirona_v2.record_event(p_org, 'teacher_unassigned', 'class', p_class);
end $$;

revoke all on function mirona_api.class_teacher_assignments(uuid,uuid),
  mirona_api.change_teacher_assignment(uuid,uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function mirona_api.class_teacher_assignments(uuid,uuid),
  mirona_api.change_teacher_assignment(uuid,uuid,uuid,uuid) to authenticated;

commit;
