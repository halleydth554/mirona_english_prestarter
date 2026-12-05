begin;

create function mirona_api.create_class(p_org uuid, p_title text, p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare class_id uuid;
begin
  if not mirona_v2.admin_grant(p_org, 'roster:write') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 80
    or p_code is null or upper(btrim(p_code)) !~ '^[A-Z0-9-]{1,16}$' then
    raise exception 'Invalid class' using errcode = '22023';
  end if;
  insert into mirona_v2.classes(org_id, title, code)
  values (p_org, btrim(p_title), upper(btrim(p_code))) returning id into class_id;
  perform mirona_v2.record_event(p_org, 'class_created', 'class', class_id);
  return class_id;
end $$;

create function mirona_api.create_teacher_profile(p_org uuid, p_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare profile_id uuid;
begin
  if not mirona_v2.admin_grant(p_org, 'accounts:manage') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_name is null or length(btrim(p_name)) not between 1 and 80 then
    raise exception 'Invalid teacher name' using errcode = '22023';
  end if;
  insert into mirona_v2.profiles(org_id, display_name)
  values (p_org, btrim(p_name)) returning id into profile_id;
  insert into mirona_v2.teachers(org_id, id) values (p_org, profile_id);
  perform mirona_v2.record_event(p_org, 'teacher_profile_created', 'teacher', profile_id);
  return profile_id;
end $$;

create or replace function mirona_api.provision_target(p_org uuid, p_profile uuid, p_role text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.admin_grant(p_org, 'accounts:manage') and p_profile is distinct from mirona_v2.actor(p_org)
    and exists (
      select 1 from mirona_v2.profiles p
      where p.org_id = p_org and p.id = p_profile and p.auth_subject is null
        and not exists (select 1 from mirona_v2.user_roles r
          where r.org_id = p.org_id and r.profile_id = p.id and r.role = 'admin')
        and (
          (p_role = 'teacher' and exists (select 1 from mirona_v2.teachers t where t.org_id = p_org and t.id = p_profile))
          or (p_role = 'student' and exists (select 1 from mirona_v2.students s where s.org_id = p_org and s.id = p_profile))
        )
    )
$$;

create or replace function mirona_api.bind_account(p_org uuid, p_profile uuid, p_subject uuid, p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
declare role_added boolean;
begin
  if not mirona_api.provision_target(p_org, p_profile, p_role) or p_subject is not distinct from auth.uid()
    then raise exception 'Access denied' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users u where u.id = p_subject and
      (case when p_role = 'student' then u.email like '%@students.mirona.invalid' else u.invited_at is not null end))
    then raise exception 'Account unavailable' using errcode = '22023'; end if;
  update mirona_v2.profiles set auth_subject = p_subject, status = case when p_role = 'student'
    then 'active'::mirona_v2.account_status else 'inactive'::mirona_v2.account_status end, session_not_before = clock_timestamp()
    where org_id = p_org and id = p_profile and auth_subject is null;
  if not found then raise exception 'Account unavailable' using errcode = '22023'; end if;
  insert into mirona_v2.user_roles(org_id, profile_id, role, granted_by)
    values (p_org, p_profile, p_role::mirona_v2.organization_role, mirona_v2.actor(p_org))
    on conflict (org_id, profile_id, role) do nothing;
  role_added := found;
  if p_role = 'teacher' then
    insert into mirona_v2.account_invitations(org_id, profile_id, auth_subject, invited_by, expires_at)
      values (p_org, p_profile, p_subject, mirona_v2.actor(p_org), now() + interval '24 hours')
      on conflict (org_id, profile_id) do update set
        auth_subject = excluded.auth_subject, invited_by = excluded.invited_by, invited_at = excluded.invited_at,
        expires_at = excluded.expires_at, accepted_at = null, revoked_at = null;
  end if;
  perform mirona_v2.record_event(p_org, 'account_created', p_role, p_profile);
  if role_added then
    perform mirona_v2.record_event(p_org, 'role_granted', p_role, p_profile);
  end if;
end $$;

create function mirona_api.account_connection_profiles(p_org uuid, p_role text)
returns table(profile_id uuid, display_name text, roster_code text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org, 'accounts:manage') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  return query
    select p.id, p.display_name, d.student_code
    from mirona_v2.profiles p
    left join mirona_v2.beta_student_details d on p_role = 'student' and d.org_id = p.org_id and d.student_id = p.id
    where p.org_id = p_org and mirona_api.provision_target(p_org, p.id, p_role)
    order by p.display_name, p.id;
end $$;

create function mirona_api.set_class_public_practice(p_org uuid, p_class uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org, 'roster:write') then
    raise exception 'Access denied' using errcode = '42501';
  end if;
  if p_enabled is null then raise exception 'Invalid class setting' using errcode = '22023'; end if;
  if p_enabled and not (
    exists (select 1 from mirona_v2.organizations where id = p_org and public_catalog)
    and exists (
      select 1 from mirona_v2.current_student_enrollments() e
      join mirona_v2.profiles p on p.org_id = e.org_id and p.id = e.student_id and p.status = 'active'
      where e.org_id = p_org and e.class_id = p_class
    )
  ) then raise exception 'Public catalog and active roster required' using errcode = '22023'; end if;
  update mirona_v2.classes set public_student_login = p_enabled
  where org_id = p_org and id = p_class and status = 'active' and public_student_login is distinct from p_enabled;
  if found then
    perform mirona_v2.record_event(p_org, case when p_enabled then 'class_practice_enabled' else 'class_practice_disabled' end, 'class', p_class);
  elsif not exists (select 1 from mirona_v2.classes where org_id = p_org and id = p_class and status = 'active') then
    raise exception 'Class unavailable' using errcode = '22023';
  end if;
end $$;

revoke all on function mirona_api.create_class(uuid,text,text), mirona_api.create_teacher_profile(uuid,text),
  mirona_api.account_connection_profiles(uuid,text), mirona_api.set_class_public_practice(uuid,uuid,boolean)
  from public, anon, authenticated, service_role;
grant execute on function mirona_api.create_class(uuid,text,text), mirona_api.create_teacher_profile(uuid,text),
  mirona_api.account_connection_profiles(uuid,text), mirona_api.set_class_public_practice(uuid,uuid,boolean)
  to authenticated;

commit;
