begin;

create function mirona_api.video_assignment_readiness(p_org uuid,p_class uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare ready boolean;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select drive_ready into ready from mirona_v2.video_policy where org_id=p_org;
  if not found then return 'policy_required'; end if;
  if not ready then return 'drive_required'; end if;
  return 'ready';
end $$;

revoke all on function mirona_api.video_assignment_readiness(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function mirona_api.video_assignment_readiness(uuid,uuid) to authenticated;

commit;
