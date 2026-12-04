begin;
alter table mirona_v2.classes add column public_student_login boolean not null default false;
alter table mirona_v2.beta_student_details add column login_name text;
alter table mirona_v2.beta_reviewed_lessons add column student_release boolean not null default false;
-- Preserve the previous beta release scope when upgrading.
update mirona_v2.beta_reviewed_lessons r set student_release=true
where exists (
  select 1 from mirona_v2.lesson_versions v join mirona_v2.lesson_placements p
    on p.org_id=v.org_id and p.lesson_id=v.lesson_id
  where v.org_id=r.org_id and v.id=r.version_id and p.slug in ('alphabet-island','number-express','little-artist-studio'));

create table mirona_v2.student_devices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  enrollment_id uuid not null,
  student_id uuid not null,
  class_id uuid not null,
  digest bytea not null unique check (octet_length(digest)=32),
  issued_at timestamptz not null default now(),
  link_expires_at timestamptz not null,
  consumed_at timestamptz,
  session_id uuid unique,
  session_expires_at timestamptz,
  revoked_at timestamptz,
  foreign key (org_id,enrollment_id,student_id,class_id) references mirona_v2.enrollments(org_id,id,student_id,class_id)
);
create index student_devices_enrollment on mirona_v2.student_devices(org_id,enrollment_id);
alter table mirona_v2.student_devices enable row level security;
revoke all on mirona_v2.student_devices from public,anon,authenticated,service_role;

create table mirona_v2.student_device_policy (
  singleton boolean primary key default true check(singleton),
  link_hours integer not null default 24 check(link_hours between 1 and 24),
  device_days integer not null default 90 check(device_days between 1 and 90)
);
alter table mirona_v2.student_device_policy enable row level security;
revoke all on mirona_v2.student_device_policy from public,anon,authenticated,service_role;
insert into mirona_v2.student_device_policy default values;

create function mirona_v2.normalized_login(p_name text) returns text
language sql immutable strict set search_path = ''
as $$
  select lower(btrim(regexp_replace(normalize(p_name, NFKC),
    '[[:space:]' || U&'\0085\1680\2000-\200A\2028\2029\202F\205F\3000' || ']+',' ','g'))
    collate pg_catalog."und-x-icu")
$$;

create function mirona_v2.current_student_enrollments()
returns setof mirona_v2.enrollments language sql stable set search_path = ''
as $$
  select e.* from mirona_v2.enrollments e join mirona_v2.classes c on c.org_id=e.org_id and c.id=e.class_id
  where c.status='active' and e.started_at<=now() and (e.ended_at is null or e.ended_at>now())
$$;

create function mirona_v2.student_device_required(p_org uuid,p_student uuid) returns boolean
language sql stable set search_path = ''
as $$
  select exists(select 1 from mirona_v2.enrollments e join mirona_v2.classes c
    on c.org_id=e.org_id and c.id=e.class_id
    where e.org_id=p_org and e.student_id=p_student and e.ended_at is null and c.public_student_login)
    or exists(select 1 from mirona_v2.student_devices d where d.org_id=p_org and d.student_id=p_student)
$$;

create or replace function mirona_v2.actor(p_org uuid) returns uuid language sql stable security definer set search_path = ''
as $$
  select p.id from mirona_v2.profiles p
  join auth.sessions s on s.user_id=p.auth_subject
  where p.org_id=p_org and p.auth_subject=auth.uid() and p.status='active'
    and s.id::text=auth.jwt()->>'session_id' and s.created_at>=p.session_not_before
    and (s.not_after is null or s.not_after>now())
    and (auth.jwt()->>'exp')::numeric>extract(epoch from now())
    and exists(select 1 from mirona_v2.environment where singleton)
    and (
      not exists(select 1 from mirona_v2.students u where u.org_id=p.org_id and u.id=p.id)
      or exists(select 1 from mirona_v2.student_devices d join mirona_v2.current_student_enrollments() e
        on e.org_id=d.org_id and e.id=d.enrollment_id
        where d.org_id=p.org_id and d.student_id=p.id and d.session_id=s.id and d.revoked_at is null
          and d.session_expires_at>now())
      or (exists(select 1 from mirona_v2.student_access a where a.org_id=p.org_id and a.student_id=p.id and a.allowed_session_id=s.id)
          and not mirona_v2.student_device_required(p.org_id,p.id))
    )
$$;

create function mirona_api.student_login_classes() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title) order by c.title,c.id),'[]')
  from mirona_v2.classes c where c.public_student_login and c.status='active'
    and exists(select 1 from mirona_v2.environment where singleton)
$$;

create function mirona_v2.resolve_student_name(p_class uuid,p_name text) returns uuid
language sql stable set search_path = ''
as $$
  select case when count(*)=1 then min(e.student_id::text)::uuid end
  from mirona_v2.current_student_enrollments() e
  join mirona_v2.classes c on c.org_id=e.org_id and c.id=e.class_id and c.public_student_login
  join mirona_v2.profiles p on p.org_id=e.org_id and p.id=e.student_id and p.status='active'
  left join mirona_v2.beta_student_details d on d.org_id=e.org_id and d.student_id=e.student_id
  where e.class_id=p_class and coalesce(d.login_name,mirona_v2.normalized_login(p.display_name))=mirona_v2.normalized_login(p_name)
$$;

create function mirona_api.identify_student(p_class uuid,p_name text) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_name is null or length(p_name)>160 or length(mirona_v2.normalized_login(p_name)) not between 1 and 80
    or not mirona_v2.limit_credential('student-identification',600) then return false; end if;
  delete from mirona_v2.credential_limits where window_at<now()-interval '1 day';
  if exists(select 1 from mirona_v2.classes c where c.id=p_class and c.public_student_login and c.status='active')
    and not mirona_v2.limit_credential('student-identification-class:'||p_class::text,120) then return false; end if;
  -- Aggregate attempts only. Public practice eligibility is independent of the resolution outcome.
  perform mirona_v2.resolve_student_name(p_class,p_name);
  return true;
end $$;

create function mirona_v2.manage_student_enrollment(p_org uuid,p_enrollment uuid,p_admin_grant text)
returns mirona_v2.enrollments language plpgsql stable set search_path = ''
as $$
declare target mirona_v2.enrollments;
begin
  select e.* into target from mirona_v2.current_student_enrollments() e where e.org_id=p_org and e.id=p_enrollment;
  if not found or not (mirona_v2.teacher_class(p_org,target.class_id) or mirona_v2.admin_grant(p_org,p_admin_grant))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return target;
end $$;

create function mirona_api.student_account_settings(p_org uuid,p_enrollment uuid,p_login_name text,p_active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare target mirona_v2.enrollments:=mirona_v2.manage_student_enrollment(p_org,p_enrollment,'roster:write');
  login text:=mirona_v2.normalized_login(p_login_name);
  bound uuid;
begin
  perform 1 from mirona_v2.classes where org_id=p_org and id=target.class_id for update;
  select auth_subject into bound from mirona_v2.profiles where org_id=p_org and id=target.student_id for update;
  if p_active is null or (p_active and bound is null) or login is null or length(login) not between 1 and 80
    then raise exception 'Learner settings unavailable' using errcode='22023'; end if;
  if exists(select 1 from mirona_v2.current_student_enrollments() e
    join mirona_v2.profiles p on p.org_id=e.org_id and p.id=e.student_id
    left join mirona_v2.beta_student_details d on d.org_id=e.org_id and d.student_id=e.student_id
    where e.org_id=p_org and e.class_id=target.class_id and e.student_id<>target.student_id
      and coalesce(d.login_name,mirona_v2.normalized_login(p.display_name))=login)
    then raise exception 'Login name already in use' using errcode='23505'; end if;
  update mirona_v2.beta_student_details set login_name=login where org_id=p_org and student_id=target.student_id;
  if not found then raise exception 'Roster details unavailable' using errcode='22023'; end if;
  update mirona_v2.profiles set status=case when p_active then 'active'::mirona_v2.account_status else 'inactive'::mirona_v2.account_status end,
    session_not_before=case when p_active and status='active' then session_not_before else clock_timestamp() end
    where org_id=p_org and id=target.student_id;
  if not p_active then
    update mirona_v2.student_devices set revoked_at=now() where org_id=p_org and student_id=target.student_id and revoked_at is null;
    delete from mirona_v2.student_access where org_id=p_org and student_id=target.student_id;
  end if;
  perform mirona_v2.record_event(p_org,'student_account_settings','student',target.student_id);
end $$;

create function mirona_api.issue_student_device(p_org uuid,p_enrollment uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare target mirona_v2.enrollments:=mirona_v2.manage_student_enrollment(p_org,p_enrollment,'accounts:manage');
  secret text; expiry timestamptz; device_id uuid;
begin
  perform 1 from mirona_v2.profiles p join auth.users u on u.id=p.auth_subject
    join mirona_v2.user_roles r on r.org_id=p.org_id and r.profile_id=p.id and r.role='student'
    where p.org_id=p_org and p.id=target.student_id and p.status='active' and u.email like '%@students.mirona.invalid' for update of p;
  if not found then raise exception 'Device unavailable' using errcode='22023'; end if;
  secret:=replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  select now()+make_interval(hours=>link_hours) into strict expiry from mirona_v2.student_device_policy where singleton;
  insert into mirona_v2.student_devices(org_id,enrollment_id,student_id,class_id,digest,link_expires_at)
    values(p_org,p_enrollment,target.student_id,target.class_id,sha256(convert_to(secret,'UTF8')),expiry)
    returning id into device_id;
  perform mirona_v2.record_event(p_org,'student_device_link_issued','student',target.student_id);
  return jsonb_build_object('id',device_id,'token',secret,'expires_at',expiry);
end $$;

create function mirona_api.consume_student_device(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare result jsonb;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' or not mirona_v2.limit_credential('student-device-exchange',300)
    then return null; end if;
  delete from mirona_v2.credential_limits where window_at<now()-interval '1 day';
  update mirona_v2.student_devices d set consumed_at=clock_timestamp()
    from mirona_v2.current_student_enrollments() e,mirona_v2.profiles p,auth.users u
    where d.digest=sha256(convert_to(p_token,'UTF8')) and d.revoked_at is null and d.consumed_at is null and d.link_expires_at>now()
      and e.org_id=d.org_id and e.id=d.enrollment_id and p.org_id=d.org_id and p.id=d.student_id and p.status='active'
      and d.issued_at>=p.session_not_before and u.id=p.auth_subject and u.email like '%@students.mirona.invalid'
    returning jsonb_build_object('id',d.id,'email',u.email) into result;
  return result;
end $$;

create function mirona_api.activate_student_device(p_device uuid,p_session uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update mirona_v2.student_devices d set session_id=s.id,
    session_expires_at=clock_timestamp()+make_interval(days=>policy.device_days)
    from mirona_v2.current_student_enrollments() e,mirona_v2.profiles p,auth.sessions s,mirona_v2.student_device_policy policy
    where d.id=p_device and d.org_id=e.org_id and d.enrollment_id=e.id and p.org_id=d.org_id and p.id=d.student_id
      and p.status='active' and s.user_id=p.auth_subject and s.id=p_session and policy.singleton
      and (s.not_after is null or s.not_after>now()) and s.created_at>=d.consumed_at and d.issued_at>=p.session_not_before
      and d.link_expires_at>now() and d.revoked_at is null and d.session_id is null;
  return found;
end $$;

create function mirona_api.student_devices(p_org uuid,p_enrollment uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform mirona_v2.manage_student_enrollment(p_org,p_enrollment,'accounts:manage');
  return (select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'issued_at',d.issued_at,
    'expires_at',coalesce(d.session_expires_at,d.link_expires_at),'status',case when d.session_id is not null then 'active'
    when d.consumed_at is null then 'pending' else 'used' end) order by d.issued_at desc),'[]')
    from mirona_v2.student_devices d where d.org_id=p_org and d.enrollment_id=p_enrollment and d.revoked_at is null
    and coalesce(d.session_expires_at,d.link_expires_at)>now());
end $$;

create function mirona_api.revoke_student_device(p_org uuid,p_enrollment uuid,p_device uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform mirona_v2.manage_student_enrollment(p_org,p_enrollment,'accounts:manage');
  update mirona_v2.student_devices set revoked_at=now()
    where org_id=p_org and enrollment_id=p_enrollment and id=p_device and revoked_at is null;
  if found then perform mirona_v2.record_event(p_org,'student_device_revoked','enrollment',p_enrollment); end if;
end $$;

create function mirona_v2.revoke_ended_student_devices() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update mirona_v2.student_devices set revoked_at=clock_timestamp()
    where org_id=new.org_id and enrollment_id=new.id and revoked_at is null;
  return new;
end $$;
create trigger revoke_ended_student_devices after update of ended_at on mirona_v2.enrollments
  for each row when (old.ended_at is distinct from new.ended_at) execute function mirona_v2.revoke_ended_student_devices();

create function mirona_v2.revoke_inactive_class_devices() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update mirona_v2.student_devices set revoked_at=clock_timestamp()
    where org_id=new.org_id and class_id=new.id and revoked_at is null;
  return new;
end $$;
create trigger revoke_inactive_class_devices after update of status on mirona_v2.classes
  for each row when (old.status is distinct from new.status and new.status='inactive')
  execute function mirona_v2.revoke_inactive_class_devices();

create function mirona_v2.guard_legacy_student_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if mirona_v2.student_device_required(new.org_id,new.student_id)
    then raise exception 'Use school device access' using errcode='42501'; end if;
  return new;
end $$;
create trigger guard_legacy_student_access before insert or update on mirona_v2.student_access
  for each row execute function mirona_v2.guard_legacy_student_access();

create function mirona_api.student_portal_session() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('status',case when p.status<>'active' or d.revoked_at is not null or e.id is null
      or d.issued_at<p.session_not_before then 'revoked'
    when d.session_expires_at<=now() or not mirona_v2.own_student(d.org_id,d.student_id) then 'expired' else 'active' end,
    'identity',case when mirona_v2.own_student(d.org_id,d.student_id) then
      jsonb_build_object('org_id',p.org_id,'profile_id',p.id,'display_name',p.display_name,'role','student','status','active') end,
    'expires_at',d.session_expires_at)
  from mirona_v2.student_devices d join mirona_v2.profiles p on p.org_id=d.org_id and p.id=d.student_id
  left join mirona_v2.current_student_enrollments() e on e.org_id=d.org_id and e.id=d.enrollment_id
  where p.auth_subject=auth.uid() and d.session_id::text=auth.jwt()->>'session_id'
$$;

revoke all on function mirona_v2.normalized_login(text),mirona_v2.current_student_enrollments(),mirona_v2.resolve_student_name(uuid,text),
  mirona_v2.manage_student_enrollment(uuid,uuid,text),mirona_v2.revoke_ended_student_devices(),
  mirona_v2.revoke_inactive_class_devices(),mirona_v2.student_device_required(uuid,uuid),mirona_v2.guard_legacy_student_access()
  from public,anon,authenticated,service_role;
revoke all on function mirona_api.student_login_classes(),mirona_api.identify_student(uuid,text),
  mirona_api.consume_student_device(text),mirona_api.activate_student_device(uuid,uuid),
  mirona_api.student_account_settings(uuid,uuid,text,boolean),mirona_api.issue_student_device(uuid,uuid),
  mirona_api.student_devices(uuid,uuid),mirona_api.revoke_student_device(uuid,uuid,uuid),mirona_api.student_portal_session() from public,anon,authenticated,service_role;
grant execute on function mirona_api.student_login_classes() to anon,authenticated;
grant execute on function mirona_api.identify_student(uuid,text),mirona_api.consume_student_device(text),
  mirona_api.activate_student_device(uuid,uuid) to service_role;
grant execute on function mirona_api.student_account_settings(uuid,uuid,text,boolean),mirona_api.issue_student_device(uuid,uuid),
  mirona_api.student_devices(uuid,uuid),mirona_api.revoke_student_device(uuid,uuid,uuid),mirona_api.student_portal_session() to authenticated;
create or replace function mirona_api.beta_worlds(p_org uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('lesson_id',x.lesson_id,'version_id',x.version_id,'version',x.version,
    'lesson_slug',x.lesson_slug,'title',x.title,'summary',x.summary,'lesson_number',r.lesson_number,
    'cover_bucket',cover.bucket,'cover_key',cover.object_key) order by r.lesson_number,x.lesson_slug),'[]'::jsonb)
  from mirona_api.published_catalog(p_org) x
  join mirona_v2.beta_reviewed_lessons r on r.org_id=p_org and r.version_id=x.version_id
  left join lateral (
    select m.bucket,m.object_key from mirona_v2.lesson_media lm join mirona_v2.media_assets m
      on m.org_id=lm.org_id and m.id=lm.asset_id
    where lm.org_id=p_org and lm.lesson_version_id=x.version_id and lm.usage_key='cover'
      and m.kind='image' and m.status='approved' and mirona_v2.can_download(m.bucket,m.object_key)
    order by m.id limit 1
  ) cover on true
  where r.student_release 
$$;

create or replace function mirona_api.beta_roster(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'roster:read'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'display_name',p.display_name,'status',p.status,
    'student_code',d.student_code,'enrollment_id',e.id,'login_name',d.login_name) order by p.display_name,p.id),'[]'::jsonb)
    from mirona_v2.enrollments e join mirona_v2.profiles p on p.org_id=e.org_id and p.id=e.student_id
    left join mirona_v2.beta_student_details d on d.org_id=e.org_id and d.student_id=e.student_id
    where e.org_id=p_org and e.class_id=p_class and e.started_at<=now() and (e.ended_at is null or e.ended_at>now()));
end $$;

create function mirona_v2.released_reading(p_org uuid,p_version uuid) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',i.stable_key,'text',v.content->>'text',
    'example',v.content->>'example')) order by case when i.kind='vocabulary' then 0 else 1 end,
    case when v.content->>'order' ~ '^[0-9]{1,4}$' then (v.content->>'order')::integer else 9999 end,i.stable_key),'[]'::jsonb)
    from mirona_v2.lesson_learning_items li join mirona_v2.learning_item_versions v on v.org_id=li.org_id and v.id=li.item_version_id
    join mirona_v2.learning_items i on i.org_id=v.org_id and i.id=v.item_id
    where li.org_id=p_org and li.lesson_version_id=p_version and v.status='published' and i.locale='en-US'
      and jsonb_typeof(v.content->'text')='string' and length(v.content->>'text') between 1 and 512
$$;

create or replace function mirona_api.beta_explore(p_org uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_worlds(p_org)) as w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  if mirona_v2.own_student(p_org,mirona_v2.actor(p_org)) and mirona_api.beta_student_home(p_org)->>'class_name' is null
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  return mirona_v2.released_reading(p_org,p_version);
end $$;

create function mirona_v2.public_student_org(p_class uuid) returns uuid
language sql stable set search_path = ''
as $$
  select c.org_id from mirona_v2.classes c join mirona_v2.organizations o on o.id=c.org_id
  where c.id=p_class and c.public_student_login and c.status='active' and o.public_catalog
$$;

create function mirona_api.public_student_worlds(p_class uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$ select mirona_api.beta_worlds(mirona_v2.public_student_org(p_class)) $$;

create function mirona_api.public_student_explore(p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare org uuid:=mirona_v2.public_student_org(p_class);
begin
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_worlds(org)) w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  return mirona_v2.released_reading(org,p_version);
end $$;

create or replace function mirona_api.close_session() returns void language plpgsql security definer set search_path = ''
as $$
begin
  update mirona_v2.student_devices d set revoked_at=now() from mirona_v2.profiles p
  where p.org_id=d.org_id and p.id=d.student_id and p.auth_subject=auth.uid()
    and d.session_id::text=auth.jwt()->>'session_id' and d.revoked_at is null;
  delete from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id';
end $$;

revoke all on function mirona_v2.public_student_org(uuid),mirona_v2.released_reading(uuid,uuid)
  from public,anon,authenticated,service_role;
revoke all on function mirona_api.public_student_worlds(uuid),mirona_api.public_student_explore(uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function mirona_api.public_student_worlds(uuid),mirona_api.public_student_explore(uuid,uuid) to anon;
commit;
