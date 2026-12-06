begin;

create function mirona_api.video_admin_setup_status(p_org uuid, p_student uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare policy mirona_v2.video_policy;
begin
  if not mirona_api.video_admin(p_org) then
    return jsonb_build_object('can_manage', false);
  end if;
  if p_student is not null and not exists (select 1 from mirona_v2.students
    where org_id=p_org and id=p_student) then
    raise exception 'Learner not found' using errcode='42501';
  end if;
  select * into policy from mirona_v2.video_policy where org_id=p_org;
  return jsonb_build_object(
    'can_manage', true, 'version', policy.consent_version, 'notice', policy.notice,
    'drive_ready', coalesce(policy.drive_ready, false),
    'current_permission', exists (select 1 from mirona_v2.video_consents
      where org_id=p_org and student_id=p_student and version=policy.consent_version and granted),
    'can_withdraw', exists (select 1 from mirona_v2.video_consents
      where org_id=p_org and student_id=p_student and granted));
end $$;

revoke all on function mirona_api.video_admin_setup_status(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function mirona_api.video_admin_setup_status(uuid,uuid) to authenticated;

create function mirona_api.video_record_verified_consent(p_org uuid, p_student uuid, p_version text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not mirona_api.video_admin(p_org) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  perform 1 from mirona_v2.video_policy where org_id=p_org and consent_version=p_version for share;
  if not found then
    raise exception 'Consent policy changed' using errcode='22023';
  end if;
  perform mirona_api.video_consent(p_org,p_student,true);
end $$;

revoke all on function mirona_api.video_record_verified_consent(uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function mirona_api.video_record_verified_consent(uuid,uuid,text) to authenticated;

commit;
