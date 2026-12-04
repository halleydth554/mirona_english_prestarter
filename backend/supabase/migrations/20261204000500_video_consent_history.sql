begin;

create table mirona_v2.video_consent_notices (
  org_id uuid references mirona_v2.organizations(id), version text, notice text not null,
  primary key(org_id,version)
);
alter table mirona_v2.video_consent_notices enable row level security;
revoke all on mirona_v2.video_consent_notices from public,anon,authenticated,service_role;
insert into mirona_v2.video_consent_notices select org_id,consent_version,notice from mirona_v2.video_policy;

create or replace function mirona_api.video_set_policy(p_org uuid,p_version text,p_notice text) returns void
language plpgsql security definer set search_path='' as $$
declare policy mirona_v2.video_policy;
begin
  if not mirona_api.video_admin(p_org) then raise exception 'Access denied' using errcode='42501'; end if;
  p_version:=btrim(p_version);
  p_notice:=btrim(p_notice);
  if p_version is null or length(p_version) not between 1 and 60 or p_notice is null or length(p_notice) not between 1 and 4000
    then raise exception 'Consent version and notice required' using errcode='22023'; end if;
  perform 1 from mirona_v2.organizations where id=p_org for update;
  select * into policy from mirona_v2.video_policy where org_id=p_org;
  if policy.consent_version=p_version and policy.notice=p_notice then return; end if;
  insert into mirona_v2.video_consent_notices values(p_org,p_version,p_notice) on conflict do nothing;
  if not found then raise exception 'Use a new consent version' using errcode='22023'; end if;
  insert into mirona_v2.video_policy(org_id,consent_version,notice) values(p_org,p_version,p_notice)
    on conflict(org_id) do update set consent_version=excluded.consent_version,notice=excluded.notice;
  perform mirona_v2.record_event(p_org,'video_policy_saved','organization',p_org);
end $$;

create or replace function mirona_api.video_consent(p_org uuid,p_student uuid,p_granted boolean) returns void
language plpgsql security definer set search_path='' as $$
declare policy_version text; recorder uuid;
begin
  if not mirona_api.video_admin(p_org) then raise exception 'Access denied' using errcode='42501'; end if;
  select consent_version into strict policy_version from mirona_v2.video_policy where org_id=p_org for share;
  perform 1 from mirona_v2.students where org_id=p_org and id=p_student for update;
  if not found then raise exception 'Learner not found' using errcode='42501'; end if;
  recorder:=mirona_v2.actor(p_org);
  if p_granted=false then
    update mirona_v2.video_consents set granted=false,recorded_by=recorder,recorded_at=now()
      where org_id=p_org and student_id=p_student and granted;
  end if;
  insert into mirona_v2.video_consents values(p_org,p_student,policy_version,p_granted,recorder,now())
    on conflict(org_id,student_id,version) do update set granted=excluded.granted,recorded_by=excluded.recorded_by,recorded_at=excluded.recorded_at;
  perform mirona_v2.record_event(p_org,case when p_granted then 'video_consent_granted' else 'video_consent_withdrawn' end,'student',p_student);
end $$;

commit;
