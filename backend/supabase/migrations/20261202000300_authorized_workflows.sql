begin;
create table mirona_v2.account_invitations (
  org_id uuid not null, profile_id uuid not null, auth_subject uuid not null references auth.users(id),
  invited_by uuid not null, invited_at timestamptz not null default now(), expires_at timestamptz not null,
  accepted_at timestamptz, revoked_at timestamptz,
  primary key (org_id,profile_id),
  foreign key (org_id,profile_id) references mirona_v2.profiles(org_id,id),
  foreign key (org_id,invited_by) references mirona_v2.profiles(org_id,id)
);
alter table mirona_v2.account_invitations enable row level security;
revoke all on mirona_v2.account_invitations from public, anon, authenticated, service_role;

create function mirona_api.provision_target(p_org uuid,p_profile uuid,p_role text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select mirona_v2.admin_grant(p_org,'accounts:manage') and p_profile is distinct from mirona_v2.actor(p_org)
    and exists(select 1 from mirona_v2.profiles p where p.org_id=p_org and p.id=p_profile and p.auth_subject is null
      and ((p_role='teacher' and exists(select 1 from mirona_v2.teachers t where t.org_id=p_org and t.id=p_profile))
        or (p_role='student' and exists(select 1 from mirona_v2.students s where s.org_id=p_org and s.id=p_profile))))
$$;

create function mirona_api.bind_account(p_org uuid,p_profile uuid,p_subject uuid,p_role text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_api.provision_target(p_org,p_profile,p_role) or p_subject is not distinct from auth.uid()
    then raise exception 'Access denied' using errcode='42501'; end if;
  if not exists(select 1 from auth.users u where u.id=p_subject and
      (case when p_role='student' then u.email like '%@students.mirona.invalid' else u.invited_at is not null end))
    then raise exception 'Account unavailable' using errcode='22023'; end if;
  update mirona_v2.profiles set auth_subject=p_subject,status=case when p_role='student'
    then 'active'::mirona_v2.account_status else 'inactive'::mirona_v2.account_status end,session_not_before=clock_timestamp()
    where org_id=p_org and id=p_profile and auth_subject is null;
  if not found then raise exception 'Account unavailable' using errcode='22023'; end if;
  insert into mirona_v2.user_roles(org_id,profile_id,role,granted_by) values
    (p_org,p_profile,p_role::mirona_v2.organization_role,mirona_v2.actor(p_org));
  if p_role='teacher' then
    insert into mirona_v2.account_invitations(org_id,profile_id,auth_subject,invited_by,expires_at)
      values(p_org,p_profile,p_subject,mirona_v2.actor(p_org),now()+interval '24 hours');
  end if;
  perform mirona_v2.record_event(p_org,'account_created',p_role,p_profile);
  perform mirona_v2.record_event(p_org,'role_granted',p_role,p_profile);
end $$;

create function mirona_api.accept_teacher_invitation() returns void
language plpgsql security definer set search_path = ''
as $$
declare invitation mirona_v2.account_invitations;
begin
  select i.* into invitation from mirona_v2.account_invitations i join auth.users u on u.id=i.auth_subject
    join auth.sessions s on s.user_id=u.id
    where i.auth_subject=auth.uid() and s.id::text=auth.jwt()->>'session_id' and u.email_confirmed_at is not null
      and (auth.jwt()->>'exp')::numeric>extract(epoch from now()) and (s.not_after is null or s.not_after>now())
      and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()
      and exists(select 1 from mirona_v2.environment where singleton)
    order by i.invited_at limit 1 for update of i;
  if not found then return; end if;
  update mirona_v2.account_invitations set accepted_at=now() where org_id=invitation.org_id and profile_id=invitation.profile_id;
  update mirona_v2.profiles set status='active' where org_id=invitation.org_id and id=invitation.profile_id
    and auth_subject=invitation.auth_subject;
  perform mirona_v2.record_event(invitation.org_id,'invitation_accepted','teacher',invitation.profile_id);
end $$;

create function mirona_api.revoke_account(p_org uuid,p_profile uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org,'accounts:manage') or p_profile is not distinct from mirona_v2.actor(p_org)
    then raise exception 'Access denied' using errcode='42501'; end if;
  -- Administrator lifecycle is managed by an operator, outside the tenant account RPC.
  update mirona_v2.profiles p set status='inactive',session_not_before=clock_timestamp()
    where p.org_id=p_org and p.id=p_profile and not exists(select 1 from mirona_v2.user_roles r where r.org_id=p_org
      and r.profile_id=p_profile and r.role='admin');
  if not found then raise exception 'Account unavailable' using errcode='22023'; end if;
  update mirona_v2.account_invitations set revoked_at=now() where org_id=p_org and profile_id=p_profile and revoked_at is null;
  delete from mirona_v2.student_access where org_id=p_org and student_id=p_profile;
  perform mirona_v2.record_event(p_org,'access_revoked','profile',p_profile);
end $$;

create function mirona_api.change_staff_grant(p_org uuid,p_profile uuid,p_permission text,p_enabled boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org,'roles:manage') or p_profile is not distinct from mirona_v2.actor(p_org)
    then raise exception 'Access denied' using errcode='42501'; end if;
  -- Privileged grant delegation is reserved for the operator bootstrap.
  if p_enabled is null or p_permission not in ('roster:read','roster:write','content:read','content:edit','content:review',
    'content:publish','reports:read','reports:export','audit:read') or not exists (
      select 1 from mirona_v2.user_roles r where r.org_id=p_org and r.profile_id=p_profile and r.role='admin'
    ) then raise exception 'Grant unavailable' using errcode='22023'; end if;
  if p_enabled then
    insert into mirona_v2.staff_permissions(org_id,profile_id,permission,granted_by)
      values(p_org,p_profile,p_permission,mirona_v2.actor(p_org)) on conflict do nothing;
  else
    delete from mirona_v2.staff_permissions where org_id=p_org and profile_id=p_profile and permission=p_permission;
  end if;
  perform mirona_v2.record_event(p_org,case when p_enabled then 'permission_granted' else 'permission_revoked' end,'profile',p_profile);
end $$;

create function mirona_api.assign_teacher(p_org uuid,p_teacher uuid,p_class uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org,'roster:write') then raise exception 'Access denied' using errcode='42501'; end if;
  if not exists(select 1 from mirona_v2.teachers t join mirona_v2.profiles p using(org_id,id)
      join mirona_v2.classes c on c.org_id=t.org_id where t.org_id=p_org and t.id=p_teacher and c.id=p_class
      and p.status='active' and c.status='active') then raise exception 'Assignment unavailable' using errcode='22023'; end if;
  insert into mirona_v2.teacher_class_assignments(org_id,teacher_id,class_id,started_at) values(p_org,p_teacher,p_class,now());
  perform mirona_v2.record_event(p_org,'teacher_assigned','class',p_class);
end $$;

create function mirona_api.place_student(p_org uuid,p_student uuid,p_class uuid,p_expected_class uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare previous uuid;
begin
  if not mirona_v2.admin_grant(p_org,'roster:write') then raise exception 'Access denied' using errcode='42501'; end if;
  perform 1 from mirona_v2.students s join mirona_v2.profiles p using(org_id,id)
    where s.org_id=p_org and s.id=p_student and p.status='active' for update of s;
  if not found or not exists(select 1 from mirona_v2.classes c where c.org_id=p_org and c.id=p_class and c.status='active')
    then raise exception 'Enrollment unavailable' using errcode='22023'; end if;
  select e.class_id into previous from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=p_student and e.ended_at is null;
  if previous is distinct from p_expected_class or previous is not distinct from p_class
    then raise exception 'Enrollment changed' using errcode='40001'; end if;
  update mirona_v2.enrollments set ended_at=now() where org_id=p_org and student_id=p_student and ended_at is null;
  insert into mirona_v2.enrollments(org_id,student_id,class_id,started_at) values(p_org,p_student,p_class,now());
  perform mirona_v2.record_event(p_org,'enrollment_changed','student',p_student);
end $$;

create function mirona_api.export_roster(p_org uuid,p_class uuid)
returns table(profile_id uuid,display_name text,status text)
language plpgsql security definer set search_path = ''
as $$
begin
  if not (mirona_v2.admin_grant(p_org,'reports:export') or mirona_v2.teacher_class(p_org,p_class))
    then raise exception 'Access denied' using errcode='42501'; end if;
  if not exists(select 1 from mirona_v2.classes c where c.org_id=p_org and c.id=p_class)
    then raise exception 'Class unavailable' using errcode='22023'; end if;
  perform mirona_v2.record_event(p_org,'roster_export','class',p_class);
  return query select p.id,p.display_name,p.status::text from mirona_v2.enrollments e join mirona_v2.profiles p
    on p.org_id=e.org_id and p.id=e.student_id where e.org_id=p_org and e.class_id=p_class
      and e.started_at<=now() and (e.ended_at is null or e.ended_at>now()) order by p.display_name,p.id;
end $$;

create policy lessons_staff on mirona_v2.lessons for select to authenticated using (mirona_v2.admin_grant(org_id,'content:read'));
create policy versions_staff on mirona_v2.lesson_versions for select to authenticated using (mirona_v2.admin_grant(org_id,'content:read'));
create policy bank_staff on mirona_v2.question_versions for select to authenticated using (mirona_v2.admin_grant(org_id,'content:read'));
create policy media_staff on mirona_v2.media_assets for select to authenticated using (mirona_v2.admin_grant(org_id,'content:read'));
grant select on mirona_v2.lessons,mirona_v2.lesson_versions,mirona_v2.question_versions,mirona_v2.media_assets to authenticated;

create function mirona_api.edit_draft(p_org uuid,p_version uuid,p_title text,p_summary text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not mirona_v2.admin_grant(p_org,'content:edit') then raise exception 'Access denied' using errcode='42501'; end if;
  if p_title is null or p_summary is null or length(btrim(p_title)) not between 1 and 80 or length(btrim(p_summary)) not between 1 and 400
    then raise exception 'Invalid content' using errcode='22023'; end if;
  update mirona_v2.lesson_versions set title=btrim(p_title),summary=btrim(p_summary)
    where org_id=p_org and id=p_version and status='draft';
  if not found then raise exception 'Draft unavailable' using errcode='22023'; end if;
  perform mirona_v2.record_event(p_org,'draft_edited','lesson_version',p_version);
end $$;

create function mirona_api.release_lesson(p_org uuid,p_version uuid,p_action text) returns void
language plpgsql security definer set search_path = ''
as $$
declare v mirona_v2.lesson_versions; previous uuid; permission text;
begin
  permission := case p_action when 'submit' then 'content:edit' when 'return' then 'content:review'
    when 'publish' then 'content:publish' when 'archive' then 'content:publish' else null end;
  if permission is null or not mirona_v2.admin_grant(p_org,permission) then raise exception 'Access denied' using errcode='42501'; end if;
  select v1.* into v from mirona_v2.lesson_versions v1 where v1.org_id=p_org and v1.id=p_version;
  if not found then raise exception 'Version unavailable' using errcode='22023'; end if;
  select l.live_version_id into previous from mirona_v2.lessons l where l.org_id=p_org and l.id=v.lesson_id for update;
  select v1.* into v from mirona_v2.lesson_versions v1 where v1.org_id=p_org and v1.id=p_version for update;
  if p_action='submit' and v.status='draft' then
    update mirona_v2.lesson_versions set status='in_review' where org_id=p_org and id=p_version;
  elsif p_action='return' and v.status='in_review' then
    update mirona_v2.lesson_versions set status='draft' where org_id=p_org and id=p_version;
  elsif p_action='publish' and v.status='in_review' then
    if length(btrim(v.title)) not between 1 and 80 or length(btrim(v.summary)) not between 1 and 400
      or not exists(select 1 from mirona_v2.lesson_placements lp where lp.org_id=p_org and lp.lesson_id=v.lesson_id)
      or not exists(select 1 from mirona_v2.activities a where a.org_id=p_org and a.lesson_version_id=v.id)
      or exists(select 1 from mirona_v2.activities a where a.org_id=p_org and a.lesson_version_id=v.id
        and a.registry_key not in ('explore','choice'))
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
    update mirona_v2.lesson_versions set status='published' where org_id=p_org and id=p_version;
    update mirona_v2.lessons set live_version_id=p_version where org_id=p_org and id=v.lesson_id;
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

revoke all on function mirona_api.provision_target(uuid,uuid,text),mirona_api.bind_account(uuid,uuid,uuid,text),
  mirona_api.accept_teacher_invitation(),mirona_api.revoke_account(uuid,uuid),
  mirona_api.change_staff_grant(uuid,uuid,text,boolean),mirona_api.assign_teacher(uuid,uuid,uuid),
  mirona_api.place_student(uuid,uuid,uuid,uuid),mirona_api.export_roster(uuid,uuid),mirona_api.edit_draft(uuid,uuid,text,text),
  mirona_api.release_lesson(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function mirona_api.provision_target(uuid,uuid,text),mirona_api.bind_account(uuid,uuid,uuid,text),
  mirona_api.accept_teacher_invitation(),mirona_api.revoke_account(uuid,uuid),
  mirona_api.change_staff_grant(uuid,uuid,text,boolean),mirona_api.assign_teacher(uuid,uuid,uuid),
  mirona_api.place_student(uuid,uuid,uuid,uuid),mirona_api.export_roster(uuid,uuid),mirona_api.edit_draft(uuid,uuid,text,text),
  mirona_api.release_lesson(uuid,uuid,text) to authenticated;
commit;
