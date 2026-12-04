begin;

alter table mirona_v2.student_device_policy
  drop constraint student_device_policy_device_days_check,
  alter column device_days set default 120,
  add constraint student_device_policy_device_days_check check (device_days between 1 and 120);

-- Extend still-authorized sessions issued under the previous default. Exclude
-- expired, revoked and shortened sessions, and keep custom policy values.
with changed_policy as (
  update mirona_v2.student_device_policy set device_days=120
  where singleton and device_days=90
  returning singleton
)
update mirona_v2.student_devices d set session_expires_at=d.session_expires_at+interval '30 days'
from mirona_v2.profiles p, mirona_v2.current_student_enrollments() e, auth.sessions s
where exists(select 1 from changed_policy)
  and p.org_id=d.org_id and p.id=d.student_id and p.status='active'
  and e.org_id=d.org_id and e.id=d.enrollment_id and e.student_id=d.student_id
  and s.id=d.session_id and s.user_id=p.auth_subject and s.created_at>=p.session_not_before
  and (s.not_after is null or s.not_after>now())
  and d.revoked_at is null and d.session_expires_at>now() and d.issued_at>=p.session_not_before
  and d.session_expires_at>=d.consumed_at+interval '90 days'
  and d.session_expires_at<d.consumed_at+interval '91 days';

commit;
