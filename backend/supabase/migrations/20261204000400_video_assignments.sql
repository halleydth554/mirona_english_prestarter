begin;
create table mirona_v2.video_policy (
  org_id uuid primary key references mirona_v2.organizations(id),
  consent_version text not null check(length(consent_version) between 1 and 60),
  notice text not null check(length(notice) between 1 and 4000),
  drive_ready boolean not null default false
);
create table mirona_v2.video_consents (
  org_id uuid, student_id uuid, version text, granted boolean not null,
  recorded_by uuid not null, recorded_at timestamptz not null default now(),
  primary key(org_id,student_id,version),
  foreign key(org_id,student_id) references mirona_v2.students(org_id,id),
  foreign key(org_id,recorded_by) references mirona_v2.profiles(org_id,id)
);
create table mirona_v2.video_assignments (
  org_id uuid, id uuid default gen_random_uuid(), class_id uuid not null, lesson_id uuid not null, lesson_version_id uuid not null,
  revision int not null check(revision>0), published boolean not null,
  title text not null, instructions text not null, reference_url text, camera boolean not null, upload boolean not null,
  retakes boolean not null, max_seconds int check(max_seconds>0), max_bytes bigint check(max_bytes>0), due_at timestamptz,
  created_by uuid not null, created_at timestamptz not null default now(),
  primary key(org_id,id), unique(org_id,class_id,lesson_id,revision), unique(org_id,id,class_id,lesson_id),
  foreign key(org_id,class_id) references mirona_v2.classes(org_id,id),
  foreign key(org_id,lesson_id,lesson_version_id) references mirona_v2.lesson_versions(org_id,lesson_id,id),
  foreign key(org_id,created_by) references mirona_v2.profiles(org_id,id),
  check(camera or upload)
);
create table mirona_v2.video_submissions (
  org_id uuid, id uuid default gen_random_uuid(), assignment_id uuid not null, student_id uuid not null, enrollment_id uuid not null,
  class_id uuid not null, lesson_id uuid not null, consent_version text not null,
  drive_file_id text unique, drive_folder_id text, drive_url text, file_name text not null,
  mime_type text not null, file_size bigint not null check(file_size>0), duration_seconds numeric,
  source text not null check(source in ('camera','upload')), upload_key uuid not null,
  status text not null default 'pending' check(status in ('pending','uploading','failed','submitted','reviewed','cancel_pending','delete_pending','deleted')),
  submitted_at timestamptz, reviewed_at timestamptz, reviewed_by uuid, feedback text, deleted_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key(org_id,id),
  foreign key(org_id,assignment_id,class_id,lesson_id) references mirona_v2.video_assignments(org_id,id,class_id,lesson_id),
  foreign key(org_id,enrollment_id,student_id,class_id) references mirona_v2.enrollments(org_id,id,student_id,class_id),
  foreign key(org_id,student_id,consent_version) references mirona_v2.video_consents(org_id,student_id,version),
  foreign key(org_id,reviewed_by) references mirona_v2.profiles(org_id,id)
);
create unique index video_submissions_one_live on mirona_v2.video_submissions(org_id,assignment_id,student_id) where status<>'deleted';
create index video_submissions_class_date on mirona_v2.video_submissions(org_id,class_id,created_at desc,id);
create index video_submissions_student on mirona_v2.video_submissions(org_id,student_id,created_at desc);
create table mirona_v2.video_transport (
  org_id uuid, submission_id uuid, session_uri text, lease uuid, lease_until timestamptz,
  primary key(org_id,submission_id),
  foreign key(org_id,submission_id) references mirona_v2.video_submissions(org_id,id)
);
create table mirona_v2.video_folders (
  org_id uuid references mirona_v2.organizations(id), folder_key text, drive_id text not null unique,
  primary key(org_id,folder_key)
);
alter table mirona_v2.video_policy enable row level security;
alter table mirona_v2.video_consents enable row level security;
alter table mirona_v2.video_assignments enable row level security;
alter table mirona_v2.video_submissions enable row level security;
alter table mirona_v2.video_transport enable row level security;
alter table mirona_v2.video_folders enable row level security;
revoke all on mirona_v2.video_policy,mirona_v2.video_consents,mirona_v2.video_assignments,
  mirona_v2.video_submissions,mirona_v2.video_transport,mirona_v2.video_folders from public,anon,authenticated,service_role;

create function mirona_v2.video_staff(p_org uuid,p_class uuid,p_write boolean) returns boolean
language sql stable set search_path='' as $$
  select mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,case when p_write then 'reports:export' else 'reports:read' end)
$$;

create function mirona_v2.video_learner(p_org uuid) returns mirona_v2.enrollments
language plpgsql stable set search_path='' as $$
declare learner mirona_v2.enrollments;
begin
  select e.* into learner from mirona_v2.student_devices d join mirona_v2.current_student_enrollments() e
    on e.org_id=d.org_id and e.id=d.enrollment_id and e.student_id=d.student_id
  where d.org_id=p_org and d.session_id::text=auth.jwt()->>'session_id'
    and d.revoked_at is null and d.session_expires_at>now() and mirona_v2.own_student(p_org,d.student_id);
  if learner.id is null then raise exception 'Trusted learner required' using errcode='42501'; end if;
  return learner;
end $$;

create function mirona_api.video_admin(p_org uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select mirona_v2.admin_grant(p_org,'accounts:manage')
$$;

create function mirona_api.video_set_policy(p_org uuid,p_version text,p_notice text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not mirona_api.video_admin(p_org) then raise exception 'Access denied' using errcode='42501'; end if;
  if length(btrim(p_notice)) not between 1 and 4000 then raise exception 'Notice required'; end if;
  insert into mirona_v2.video_policy(org_id,consent_version,notice) values(p_org,btrim(p_version),btrim(p_notice))
    on conflict(org_id) do update set consent_version=excluded.consent_version,notice=excluded.notice
      where video_policy.consent_version is distinct from excluded.consent_version or video_policy.notice=excluded.notice;
  if not found then raise exception 'Change the consent version when updating the notice'; end if;
  perform mirona_v2.record_event(p_org,'video_policy_saved','organization',p_org);
end $$;

create function mirona_api.video_consent(p_org uuid,p_student uuid,p_granted boolean) returns void
language plpgsql security definer set search_path='' as $$
declare policy_version text;
begin
  if not mirona_api.video_admin(p_org) then raise exception 'Access denied' using errcode='42501'; end if;
  select consent_version into strict policy_version from mirona_v2.video_policy where org_id=p_org;
  insert into mirona_v2.video_consents values(p_org,p_student,policy_version,p_granted,mirona_v2.actor(p_org),now())
  on conflict(org_id,student_id,version) do update set granted=excluded.granted,recorded_by=excluded.recorded_by,recorded_at=excluded.recorded_at;
  perform mirona_v2.record_event(p_org,case when p_granted then 'video_consent_granted' else 'video_consent_withdrawn' end,'student',p_student);
end $$;

create function mirona_api.video_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  return (select to_jsonb(v) from mirona_v2.video_assignments v where v.org_id=p_org and v.class_id=p_class
    and v.lesson_id=(select lesson_id from mirona_v2.lesson_versions where org_id=p_org and id=p_version) order by revision desc limit 1);
end $$;

create function mirona_api.video_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_publish boolean,
  p_title text,p_instructions text,p_reference text,p_camera boolean,p_upload boolean,p_retakes boolean,
  p_max_seconds int,p_max_bytes bigint,p_due timestamptz) returns int
language plpgsql security definer set search_path='' as $$
declare lesson uuid; latest int; assignment uuid;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  perform 1 from mirona_v2.classes where org_id=p_org and id=p_class and status='active' for update;
  if not found or not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_api.beta_worlds(p_org)) w where w->>'version_id'=p_version::text;
  if lesson is null or p_title is null or length(btrim(p_title)) not between 1 and 120
    or p_instructions is null or length(btrim(p_instructions)) not between 1 and 4000
    or p_reference is not null and (p_reference !~ '^https://[^[:space:]]+$' or length(p_reference)>1000)
    then raise exception 'Invalid video assignment' using errcode='22023'; end if;
  if p_publish and not exists(select 1 from mirona_v2.video_policy where org_id=p_org and drive_ready)
    then raise exception 'Video policy unavailable' using errcode='42501'; end if;
  select coalesce(max(revision),0) into latest from mirona_v2.video_assignments where org_id=p_org and class_id=p_class and lesson_id=lesson;
  if latest is distinct from p_expected then raise exception 'Configuration changed' using errcode='40001'; end if;
  insert into mirona_v2.video_assignments(org_id,class_id,lesson_id,lesson_version_id,revision,published,title,instructions,reference_url,
    camera,upload,retakes,max_seconds,max_bytes,due_at,created_by)
  values(p_org,p_class,lesson,p_version,latest+1,p_publish,btrim(p_title),btrim(p_instructions),p_reference,p_camera,p_upload,p_retakes,
    p_max_seconds,p_max_bytes,p_due,mirona_v2.actor(p_org)) returning id into assignment;
  perform mirona_v2.record_event(p_org,case when p_publish then 'video_assignment_published' else 'video_assignment_drafted' end,'video_assignment',assignment);
  return latest+1;
end $$;

create function mirona_v2.video_public_submission(s mirona_v2.video_submissions) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object('id',s.id,'assignment_id',s.assignment_id,'student_id',s.student_id,'lesson_id',s.lesson_id,
    'status',s.status,'submitted_at',s.submitted_at,'feedback',s.feedback,'file_size',s.file_size,'mime_type',s.mime_type)
$$;

create function mirona_api.video_student_assignment(p_org uuid,p_lesson uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare learner mirona_v2.enrollments:=mirona_v2.video_learner(p_org);
begin
  return (select jsonb_build_object('assignment',to_jsonb(a)-'created_by','consent',coalesce(c.granted,false),
    'consent_version',v.consent_version,'notice',v.notice,'drive_ready',v.drive_ready,
    'submission',case when s.id is not null then mirona_v2.video_public_submission(s) end)
    from mirona_v2.video_assignments a join mirona_v2.video_policy v on v.org_id=a.org_id
    left join mirona_v2.video_consents c on c.org_id=a.org_id and c.student_id=learner.student_id and c.version=v.consent_version
    left join lateral (select * from mirona_v2.video_submissions sub where sub.org_id=a.org_id and sub.assignment_id=a.id
      and sub.student_id=learner.student_id order by sub.status='deleted',sub.created_at desc,sub.id desc limit 1) s on true
    where a.org_id=p_org and a.class_id=learner.class_id and a.lesson_id=p_lesson and a.published
    order by a.revision desc limit 1);
end $$;

create function mirona_v2.video_submission_allowed(p_org uuid,p_assignment uuid,p_source text,p_size bigint) returns mirona_v2.enrollments
language plpgsql stable set search_path='' as $$
declare learner mirona_v2.enrollments:=mirona_v2.video_learner(p_org);
begin
  if not exists(select 1 from mirona_v2.video_assignments a join mirona_v2.video_policy v on v.org_id=a.org_id
    join mirona_v2.video_consents c on c.org_id=a.org_id and c.student_id=learner.student_id and c.version=v.consent_version and c.granted
    where a.org_id=p_org and a.id=p_assignment and a.class_id=learner.class_id and a.published and v.drive_ready
      and not exists(select 1 from mirona_v2.video_assignments newer where newer.org_id=a.org_id and newer.class_id=a.class_id
        and newer.lesson_id=a.lesson_id and newer.published and newer.revision>a.revision)
      and (a.due_at is null or a.due_at>=now()) and p_size>0 and (a.max_bytes is null or p_size<=a.max_bytes)
      and ((p_source='camera' and a.camera) or (p_source='upload' and a.upload)))
    then raise exception 'Video submission unavailable' using errcode='42501'; end if;
  return learner;
end $$;

create function mirona_api.video_reserve(p_org uuid,p_assignment uuid,p_source text,p_mime text,p_size bigint,p_key uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare learner mirona_v2.enrollments:=mirona_v2.video_submission_allowed(p_org,p_assignment,p_source,p_size);
  result uuid; extension text; version text; assignment mirona_v2.video_assignments;
begin
  extension:=case p_mime when 'video/webm' then 'webm' when 'video/mp4' then 'mp4' when 'video/quicktime' then 'mov' end;
  if extension is null then raise exception 'Unsupported video type' using errcode='22023'; end if;
  select * into strict assignment from mirona_v2.video_assignments a where a.org_id=p_org and a.id=p_assignment;
  select consent_version into strict version from mirona_v2.video_policy where org_id=p_org;
  result:=gen_random_uuid();
  insert into mirona_v2.video_submissions(org_id,id,assignment_id,student_id,enrollment_id,class_id,lesson_id,consent_version,
    file_name,mime_type,file_size,source,upload_key)
  values(p_org,result,p_assignment,learner.student_id,learner.id,learner.class_id,assignment.lesson_id,version,
    result||'.'||extension,p_mime,p_size,p_source,p_key)
  on conflict(org_id,assignment_id,student_id) where status<>'deleted' do nothing;
  if not found then
    select id into result from mirona_v2.video_submissions s where s.org_id=p_org and s.assignment_id=p_assignment and s.student_id=learner.student_id
      and s.enrollment_id=learner.id and s.consent_version=version and s.mime_type=p_mime and s.file_size=p_size and s.source=p_source and s.upload_key=p_key
      and s.status in ('pending','uploading','failed');
    if result is null then raise exception 'A submission already exists' using errcode='23505'; end if;
  end if;
  return result;
end $$;

create function mirona_api.video_access(p_org uuid,p_id uuid,p_action text,p_key uuid default null) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare s mirona_v2.video_submissions; learner mirona_v2.enrollments;
begin
  select * into s from mirona_v2.video_submissions where org_id=p_org and id=p_id;
  if not found then return false; end if;
  if p_action='read' then
    return s.status in ('submitted','reviewed') and mirona_v2.video_staff(p_org,s.class_id,false)
      and exists(select 1 from mirona_v2.video_consents c where c.org_id=p_org and c.student_id=s.student_id
        and c.version=s.consent_version and c.granted);
  elsif p_action='delete' then
    return s.status in ('pending','uploading','failed','submitted','reviewed','delete_pending','cancel_pending')
      and mirona_v2.video_staff(p_org,s.class_id,true);
  elsif p_action='cancel' then
    learner:=mirona_v2.video_learner(p_org);
    return learner.id=s.enrollment_id and s.status in ('pending','uploading','failed','cancel_pending');
  elsif p_action='upload' then
    if s.upload_key is distinct from p_key then return false; end if;
    learner:=mirona_v2.video_submission_allowed(p_org,s.assignment_id,s.source,s.file_size);
    return learner.id=s.enrollment_id and s.status in ('pending','uploading','failed')
      and exists(select 1 from mirona_v2.video_policy v where v.org_id=p_org and v.consent_version=s.consent_version);
  end if;
  return false;
end $$;

create function mirona_api.video_staff_list(p_org uuid,p_class uuid,p_student uuid default null,p_lesson uuid default null,
  p_assignment uuid default null,p_after timestamptz default 'infinity') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not mirona_v2.video_staff(p_org,p_class,false) then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(r.data order by r.created_at desc,r.id),'[]') from (
    select s.id,s.created_at,mirona_v2.video_public_submission(s)||jsonb_build_object('student',p.display_name,'lesson',v.title,
      'assignment',a.title,'revision',a.revision,'created_at',s.created_at,'can_manage',mirona_v2.video_staff(p_org,p_class,true)) data
    from mirona_v2.video_submissions s join mirona_v2.profiles p on p.org_id=s.org_id and p.id=s.student_id
    join mirona_v2.video_assignments a on a.org_id=s.org_id and a.id=s.assignment_id
    join mirona_v2.lesson_versions v on v.org_id=a.org_id and v.id=a.lesson_version_id
    where s.org_id=p_org and s.class_id=p_class and s.created_at<p_after
      and (p_student is null or s.student_id=p_student) and (p_lesson is null or s.lesson_id=p_lesson)
      and (p_assignment is null or s.assignment_id=p_assignment)
    order by s.created_at desc,s.id limit 100
  ) r);
end $$;

create function mirona_api.video_review(p_org uuid,p_id uuid,p_feedback text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_feedback is null or length(p_feedback)>4000 then raise exception 'Invalid feedback'; end if;
  update mirona_v2.video_submissions s set status='reviewed',feedback=btrim(p_feedback),reviewed_at=now(),
    reviewed_by=mirona_v2.actor(p_org),updated_at=now()
    where s.org_id=p_org and s.id=p_id and s.status in ('submitted','reviewed') and mirona_v2.video_staff(p_org,s.class_id,true);
  if not found then raise exception 'Access denied' using errcode='42501'; end if;
  perform mirona_v2.record_event(p_org,'video_reviewed','video_submission',p_id);
end $$;

-- Caller-scoped request hides playback immediately. Edge retries the provider operation.
create function mirona_api.video_request_removal(p_org uuid,p_id uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_action not in ('cancel','delete') or not mirona_api.video_access(p_org,p_id,p_action)
    then raise exception 'Access denied' using errcode='42501'; end if;
  update mirona_v2.video_submissions s set status=case when p_action='delete' then 'delete_pending' else 'cancel_pending' end,updated_at=now()
  where s.org_id=p_org and s.id=p_id and (p_action='delete' and s.status<>'deleted'
    or p_action='cancel' and s.status in ('pending','uploading','failed','cancel_pending'));
  if not found then raise exception 'Access denied' using errcode='42501'; end if;
  perform mirona_v2.record_event(p_org,'video_'||p_action||'_requested','video_submission',p_id);
end $$;

create function mirona_api.video_folder(p_org uuid,p_key text,p_candidate text default null) returns text
language plpgsql security definer set search_path='' as $$
begin
  if p_candidate is not null then insert into mirona_v2.video_folders values(p_org,p_key,p_candidate) on conflict(org_id,folder_key) do nothing; end if;
  return (select drive_id from mirona_v2.video_folders where org_id=p_org and folder_key=p_key);
end $$;

create function mirona_api.video_claim(p_org uuid,p_id uuid,p_lease uuid,p_action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s mirona_v2.video_submissions; uri text; max_duration int;
begin
  select * into s from mirona_v2.video_submissions where org_id=p_org and id=p_id for update;
  if not found or not (p_action='upload' and s.status in ('pending','uploading','failed')
    or p_action='remove' and s.status in ('delete_pending','cancel_pending')) then return null; end if;
  insert into mirona_v2.video_transport(org_id,submission_id,lease,lease_until) values(p_org,p_id,p_lease,now()+interval '2 minutes')
    on conflict(org_id,submission_id) do update set lease=excluded.lease,lease_until=excluded.lease_until
    where video_transport.lease_until is null or video_transport.lease_until<now()
    returning session_uri into uri;
  if not found then return null; end if;
  select max_seconds into max_duration from mirona_v2.video_assignments where org_id=p_org and id=s.assignment_id;
  return (to_jsonb(s)-'upload_key')||jsonb_build_object('session_uri',uri,'max_seconds',max_duration);
end $$;

create function mirona_api.video_save_transport(p_org uuid,p_id uuid,p_lease uuid,p_state text,p_file text default null,
  p_folder text default null,p_uri text default null,p_duration numeric default null,p_url text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare s mirona_v2.video_submissions;
begin
  select * into s from mirona_v2.video_submissions where org_id=p_org and id=p_id for update;
  if not found then return false; end if;
  perform 1 from mirona_v2.video_transport where org_id=p_org and submission_id=p_id and lease=p_lease and lease_until>now() for update;
  if not found then return false; end if;
  if p_state='release' then
    update mirona_v2.video_transport set lease=null,lease_until=null where org_id=p_org and submission_id=p_id;
    return true;
  end if;
  if not (p_state in ('uploading','failed','submitted') and s.status in ('pending','uploading','failed')
    or p_state='deleted' and s.status in ('delete_pending','cancel_pending')) then return false; end if;
  if p_state='submitted' and not exists(select 1 from mirona_v2.video_policy p
    join mirona_v2.video_consents c on c.org_id=p.org_id and c.version=p.consent_version and c.granted
    join mirona_v2.current_student_enrollments() e on e.org_id=c.org_id and e.student_id=c.student_id
    where p.org_id=p_org and c.version=s.consent_version and e.id=s.enrollment_id) then return false; end if;
  update mirona_v2.video_submissions set status=p_state,drive_file_id=coalesce(p_file,drive_file_id),
    drive_folder_id=coalesce(p_folder,drive_folder_id),drive_url=coalesce(p_url,drive_url),
    duration_seconds=coalesce(p_duration,duration_seconds),
    submitted_at=case when p_state='submitted' then now() else submitted_at end,
    deleted_at=case when p_state='deleted' then now() else deleted_at end,updated_at=now()
  where org_id=p_org and id=p_id;
  update mirona_v2.video_transport set session_uri=case when p_state in ('submitted','deleted') then null else p_uri end
  where org_id=p_org and submission_id=p_id;
  if p_state='deleted' then
    insert into mirona_v2.audit_events(org_id,action,resource_type,resource_id,result)
      values(p_org,'video_removed','video_submission',p_id,'success');
  end if;
  return true;
end $$;

create function mirona_api.video_drive_object(p_org uuid,p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('file',drive_file_id,'folder',drive_folder_id,'name',file_name,'mime',mime_type,'size',file_size)
  from mirona_v2.video_submissions where org_id=p_org and id=p_id and status in ('submitted','reviewed')
$$;

create function mirona_api.video_drive_ready(p_org uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update mirona_v2.video_policy set drive_ready=true where org_id=p_org;
  return found;
end $$;

-- Apply grants only to the explicitly listed new functions. All tables remain RPC-only.
do $$
declare f record;
begin
  for f in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('mirona_v2','mirona_api') and left(p.proname,6)='video_'
  loop
    execute format('revoke all on function %I.%I(%s) from public,anon,authenticated,service_role',f.nspname,f.proname,f.args);
    if f.nspname='mirona_api' then
      execute format('grant execute on function %I.%I(%s) to %I',f.nspname,f.proname,f.args,
        case when f.proname in ('video_folder','video_claim','video_save_transport','video_drive_object','video_drive_ready') then 'service_role' else 'authenticated' end);
    end if;
  end loop;
end $$;
commit;
