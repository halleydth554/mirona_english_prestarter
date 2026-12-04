begin;

-- Retire the pre-Trusted Device exchange after all original V2 migrations.
drop function mirona_api.issue_student_access(uuid,uuid);
drop function mirona_api.consume_student_access(text,text);
drop function mirona_api.activate_student_session(text,uuid);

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
    )
$$;

commit;
