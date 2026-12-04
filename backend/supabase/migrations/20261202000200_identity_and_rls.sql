-- Apply after the Phase 2D foundation in a dedicated local or staging Supabase database.
begin;
create schema mirona_api;
revoke all on schema mirona_api from public;
grant usage on schema mirona_api to anon, authenticated, service_role;
grant usage on schema mirona_v2 to authenticated;

create table mirona_v2.environment (
  singleton boolean primary key default true check (singleton),
  name text not null check (name in ('local', 'staging'))
);
alter table mirona_v2.environment enable row level security;
revoke all on mirona_v2.environment from public, anon, authenticated, service_role;
alter table mirona_v2.organizations add column public_catalog boolean not null default false;
alter table mirona_v2.profiles add constraint profiles_supabase_subject_fk foreign key (auth_subject) references auth.users(id) on delete set null;
alter table mirona_v2.profiles add column session_not_before timestamptz not null default '-infinity';
alter table mirona_v2.profiles add column admin_enabled boolean not null default false;
alter table mirona_v2.audit_events add column result text not null default 'success' check (result in ('success','denied','failed'));

create table mirona_v2.student_access (
  org_id uuid not null, student_id uuid not null, locator text not null unique,
  digest bytea not null, expires_at timestamptz not null, consumed_at timestamptz, allowed_session_id uuid,
  primary key (org_id, student_id),
  foreign key (org_id, student_id) references mirona_v2.students(org_id, id),
  check (locator ~ '^[a-f0-9]{12}$'), check (octet_length(digest) = 32)
);
create table mirona_v2.credential_limits (
  bucket bytea primary key, window_at timestamptz not null, hits integer not null check (hits > 0)
);
alter table mirona_v2.student_access enable row level security;
alter table mirona_v2.credential_limits enable row level security;
revoke all on mirona_v2.student_access, mirona_v2.credential_limits from public, anon, authenticated, service_role;

create function mirona_api.environment() returns text language sql stable security definer set search_path = ''
as $$ select name from mirona_v2.environment where singleton $$;

create function mirona_v2.actor(p_org uuid) returns uuid language sql stable security definer set search_path = ''
as $$
  select p.id from mirona_v2.profiles p
  join auth.sessions s on s.user_id = p.auth_subject
  where p.org_id = p_org and p.auth_subject = auth.uid() and p.status = 'active'
    and s.id::text = auth.jwt()->>'session_id' and s.created_at >= p.session_not_before
    and (s.not_after is null or s.not_after > now())
    and (auth.jwt()->>'exp')::numeric > extract(epoch from now())
    and exists(select 1 from mirona_v2.environment where singleton)
    and (not exists(select 1 from mirona_v2.students u where u.org_id=p.org_id and u.id=p.id)
        or exists(select 1 from mirona_v2.student_access a where a.org_id=p.org_id and a.student_id=p.id
          and a.allowed_session_id=s.id))
$$;

create function mirona_v2.has_role(p_org uuid, p_role mirona_v2.organization_role) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from mirona_v2.user_roles r where r.org_id = p_org and r.profile_id = mirona_v2.actor(p_org)
    and r.role = p_role and (p_role <> 'admin' or (auth.jwt()->>'aal' = 'aal2' and exists(
      select 1 from mirona_v2.profiles p where p.org_id=r.org_id and p.id=r.profile_id and p.admin_enabled))))
$$;

create function mirona_v2.admin_grant(p_org uuid, p_permission text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.has_role(p_org, 'admin') and exists(
    select 1 from mirona_v2.staff_permissions g where g.org_id = p_org and g.profile_id = mirona_v2.actor(p_org) and g.permission = p_permission
  )
$$;

create function mirona_v2.teacher_class(p_org uuid, p_class uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.has_role(p_org, 'teacher') and exists(
    select 1 from mirona_v2.teacher_class_assignments a where a.org_id = p_org and a.class_id = p_class
      and a.teacher_id = mirona_v2.actor(p_org) and a.started_at <= now() and (a.ended_at is null or a.ended_at > now())
  )
$$;

create function mirona_v2.own_student(p_org uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(mirona_v2.has_role(p_org, 'student') and mirona_v2.actor(p_org) = p_student, false)
$$;

create function mirona_v2.can_read_student(p_org uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.own_student(p_org,p_student) or mirona_v2.admin_grant(p_org,'roster:read') or exists(
    select 1 from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=p_student
      and e.started_at <= now() and mirona_v2.teacher_class(e.org_id,e.class_id))
$$;
create function mirona_v2.can_read_class(p_org uuid, p_class uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'roster:read') or exists(
    select 1 from mirona_v2.enrollments e where e.org_id=p_org and e.class_id=p_class
      and e.started_at <= now() and (e.ended_at is null or e.ended_at > now()) and mirona_v2.own_student(e.org_id,e.student_id))
$$;

create policy profiles_scoped on mirona_v2.profiles for select to authenticated using (
  id = mirona_v2.actor(org_id) or mirona_v2.admin_grant(org_id,'roster:read') or exists (
    select 1 from mirona_v2.students s where s.org_id=profiles.org_id and s.id=profiles.id and mirona_v2.can_read_student(s.org_id,s.id)));
create policy students_scoped on mirona_v2.students for select to authenticated using (mirona_v2.can_read_student(org_id,id));
create policy teachers_scoped on mirona_v2.teachers for select to authenticated using (
  id = mirona_v2.actor(org_id) or mirona_v2.admin_grant(org_id,'roster:read'));
create policy classes_scoped on mirona_v2.classes for select to authenticated using (mirona_v2.can_read_class(org_id,id));
create policy enrollments_scoped on mirona_v2.enrollments for select to authenticated using (
  mirona_v2.own_student(org_id,student_id) or mirona_v2.teacher_class(org_id,class_id) or mirona_v2.admin_grant(org_id,'roster:read'));
create policy teacher_classes_scoped on mirona_v2.teacher_class_assignments for select to authenticated using (
  (teacher_id=mirona_v2.actor(org_id) and mirona_v2.teacher_class(org_id,class_id)) or mirona_v2.admin_grant(org_id,'roster:read'));
create policy assignments_scoped on mirona_v2.assignments for select to authenticated using (mirona_v2.can_read_class(org_id,class_id));
create policy sessions_scoped on mirona_v2.learning_sessions for select to authenticated using (
  mirona_v2.own_student(org_id,student_id) or mirona_v2.teacher_class(org_id,class_id) or mirona_v2.admin_grant(org_id,'reports:read'));
create policy attempts_scoped on mirona_v2.answer_attempts for select to authenticated using (
  exists (select 1 from mirona_v2.learning_sessions s where s.org_id=answer_attempts.org_id and s.id=answer_attempts.session_id));
create policy audit_scoped on mirona_v2.audit_events for select to authenticated using (mirona_v2.admin_grant(org_id,'audit:read'));

revoke all on all tables in schema mirona_v2 from public, anon, authenticated, service_role;
grant select (org_id,id,display_name,status) on mirona_v2.profiles to authenticated;
grant select on mirona_v2.students, mirona_v2.teachers, mirona_v2.classes, mirona_v2.enrollments, mirona_v2.teacher_class_assignments,
  mirona_v2.assignments, mirona_v2.learning_sessions, mirona_v2.answer_attempts, mirona_v2.audit_events to authenticated;

create function mirona_api.me() returns table(org_id uuid, profile_id uuid, display_name text, role text, status text)
language sql stable security definer set search_path = ''
as $$
  select p.org_id, p.id, p.display_name, r.role::text,
    case when p.status<>'active' then 'disabled' when mirona_v2.actor(p.org_id) is null then 'expired'
      when r.role='admin' and auth.jwt()->>'aal' is distinct from 'aal2' then 'mfa-required'
      when r.role='admin' and not p.admin_enabled then 'disabled' else 'active' end
  from mirona_v2.profiles p join mirona_v2.user_roles r on r.org_id=p.org_id and r.profile_id=p.id
  where p.auth_subject=auth.uid() and exists(select 1 from mirona_v2.environment where singleton)
$$;

create function mirona_v2.catalog_allowed(p_org uuid) returns boolean language sql stable security definer set search_path = ''
as $$
  select exists(select 1 from mirona_v2.environment where singleton) and
    (mirona_v2.actor(p_org) is not null or (auth.uid() is null and exists(
      select 1 from mirona_v2.organizations o where o.id=p_org and o.public_catalog)))
$$;
create function mirona_api.published_catalog(p_org uuid) returns table (
  curriculum_slug text, course_slug text, unit_slug text, lesson_slug text, lesson_id uuid, version_id uuid,
  version integer, title text, summary text
) language sql stable security definer set search_path = ''
as $$
  select cu.slug, c.slug, u.slug, lp.slug, l.id, v.id, v.version, v.title, v.summary
  from mirona_v2.lessons l join mirona_v2.lesson_versions v
    on v.org_id=l.org_id and v.lesson_id=l.id and v.id=l.live_version_id and v.status='published'
  join mirona_v2.lesson_placements lp on lp.org_id=l.org_id and lp.lesson_id=l.id
  join mirona_v2.units u on u.org_id=lp.org_id and u.id=lp.unit_id
  join mirona_v2.courses c on c.org_id=u.org_id and c.id=u.course_id
  join mirona_v2.curricula cu on cu.org_id=c.org_id and cu.id=c.curriculum_id
  where l.org_id=p_org and mirona_v2.catalog_allowed(p_org)
  order by cu.display_order,c.display_order,u.display_order,lp.display_order,lp.slug
$$;

create function mirona_v2.record_event(p_org uuid, p_action text, p_resource_type text, p_resource uuid) returns void
language sql security definer set search_path = ''
as $$
  insert into mirona_v2.audit_events(org_id,actor_id,action,resource_type,resource_id,result)
    values (p_org,mirona_v2.actor(p_org),p_action,p_resource_type,p_resource,'success')
$$;

create function mirona_api.close_session() returns void language plpgsql security definer set search_path = ''
as $$
begin
  -- Remove only the Auth session represented by the verified JWT.
  delete from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id';
end $$;

create function mirona_api.issue_student_access(p_org uuid, p_student uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare locator_code text; access_code text; expiry timestamptz := now()+interval '15 minutes';
begin
  if not (mirona_v2.admin_grant(p_org,'accounts:manage') or exists (
    select 1 from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=p_student and e.started_at<=now()
      and (e.ended_at is null or e.ended_at>now()) and mirona_v2.teacher_class(e.org_id,e.class_id)
  )) then raise exception 'Access denied' using errcode='42501'; end if;
  perform 1 from mirona_v2.students s join mirona_v2.profiles p using (org_id,id)
    join auth.users u on u.id=p.auth_subject
    where s.org_id=p_org and s.id=p_student and p.status='active' and u.email like '%@students.mirona.invalid' for update of p;
  if not found then raise exception 'Credential unavailable' using errcode='22023'; end if;
  locator_code := substr(replace(gen_random_uuid()::text,'-',''),1,12);
  access_code := replace(gen_random_uuid()::text,'-','');
  update mirona_v2.profiles set session_not_before=clock_timestamp() where org_id=p_org and id=p_student;
  insert into mirona_v2.student_access(org_id,student_id,locator,digest,expires_at)
    values(p_org,p_student,locator_code,sha256(convert_to(access_code,'UTF8')),expiry)
    on conflict (org_id,student_id) do update set locator=excluded.locator,digest=excluded.digest,
      expires_at=excluded.expires_at,consumed_at=null,allowed_session_id=null;
  perform mirona_v2.record_event(p_org,'student_access_reset','student',p_student);
  return jsonb_build_object('student_code',locator_code,'access_code',access_code,'expires_at',expiry);
end $$;

create function mirona_api.activate_student_session(p_locator text,p_session uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update mirona_v2.student_access a set allowed_session_id=s.id
    from mirona_v2.profiles p,auth.sessions s
    where a.org_id=p.org_id and a.student_id=p.id and p.auth_subject=s.user_id and p.status='active'
      and s.id=p_session and s.created_at>=p.session_not_before and s.created_at>=a.consumed_at
      and (s.not_after is null or s.not_after>now()) and a.locator=p_locator and a.consumed_at is not null
      and a.expires_at>now() and a.allowed_session_id is null
      and exists(select 1 from mirona_v2.environment where singleton);
  return found;
end $$;

create function mirona_v2.limit_credential(p_key text, p_max integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare h integer; at timestamptz := date_trunc('minute',now()) - make_interval(mins => extract(minute from now())::integer % 15);
begin
  insert into mirona_v2.credential_limits(bucket,window_at,hits) values (sha256(convert_to(p_key,'UTF8')),at,1)
  on conflict(bucket) do update set hits=case when credential_limits.window_at=excluded.window_at
    then least(credential_limits.hits+1, p_max+1) else 1 end, window_at=excluded.window_at
  returning hits into h;
  return h<=p_max;
end $$;

create function mirona_api.consume_student_access(p_locator text, p_code text) returns text
language plpgsql security definer set search_path = ''
as $$
declare result_email text;
begin
  if p_locator is null or p_code is null or p_locator !~ '^[a-f0-9]{12}$' or p_code !~ '^[a-f0-9]{32}$'
    or not exists(select 1 from mirona_v2.environment where singleton) then return null; end if;
  if not mirona_v2.limit_credential('student-exchange', 300) then return null; end if;
  if not mirona_v2.limit_credential('locator:'||p_locator, 6) then return null; end if;
  delete from mirona_v2.credential_limits where window_at < now()-interval '1 day';
  update mirona_v2.student_access a set consumed_at=clock_timestamp()
    from mirona_v2.profiles p, auth.users u
    where a.org_id=p.org_id and a.student_id=p.id and p.auth_subject=u.id and p.status='active'
      and u.email like '%@students.mirona.invalid' and a.locator=p_locator and a.expires_at>now() and a.consumed_at is null
      and a.digest=sha256(convert_to(p_code,'UTF8'))
      and exists(select 1 from mirona_v2.user_roles r where r.org_id=p.org_id and r.profile_id=p.id and r.role='student')
    returning u.email into result_email;
  return result_email;
end $$;

-- Defaults deny execute, including service_role. Only the credential exchange is server-only.
revoke all on all functions in schema mirona_v2 from public, anon, authenticated, service_role;
revoke all on all functions in schema mirona_api from public, anon, authenticated, service_role;
grant execute on function mirona_v2.actor(uuid), mirona_v2.admin_grant(uuid,text),
  mirona_v2.can_read_student(uuid,uuid), mirona_v2.own_student(uuid,uuid), mirona_v2.teacher_class(uuid,uuid),
  mirona_v2.can_read_class(uuid,uuid) to authenticated;
grant execute on function mirona_api.environment() to anon,authenticated,service_role;
grant execute on function mirona_api.me(), mirona_api.close_session(), mirona_api.issue_student_access(uuid,uuid) to authenticated;
grant execute on function mirona_api.published_catalog(uuid) to anon,authenticated;
grant execute on function mirona_api.consume_student_access(text,text),mirona_api.activate_student_session(text,uuid) to service_role;
commit;
