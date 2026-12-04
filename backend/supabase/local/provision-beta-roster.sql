\set ON_ERROR_STOP on
begin;
select set_config('mirona.beta_org', :'beta_org', true);
select set_config('mirona.beta_expected_environment', :'expected_environment', true);
do $$
declare oid uuid:=current_setting('mirona.beta_org')::uuid; group_id uuid; sid uuid; n int; roster_code text;
  expected text:=current_setting('mirona.beta_expected_environment');
begin
  if expected not in ('local','staging') or not exists(select 1 from mirona_v2.environment where singleton and name=expected)
    then raise exception 'This script requires the selected local or staging environment'; end if;
  perform 1 from mirona_v2.organizations where id=oid for update;
  if not found then raise exception 'School organization unavailable'; end if;
  insert into mirona_v2.classes(org_id,title,code) values(oid,'G1 01','G101') on conflict(org_id,code) do nothing;
  select id into group_id from mirona_v2.classes where org_id=oid and mirona_v2.classes.code='G101' and status='active';
  if group_id is null then raise exception 'Class unavailable'; end if;
  for n in 1..7 loop
    roster_code := 'G101-' || lpad(n::text,2,'0');
    select d.student_id into sid from mirona_v2.beta_student_details d where d.org_id=oid and d.student_code=roster_code;
    if not found then
      insert into mirona_v2.profiles(org_id,display_name,status) values(oid,'Student ' || lpad(n::text,2,'0'),'inactive') returning id into sid;
      insert into mirona_v2.students(org_id,id) values(oid,sid);
      insert into mirona_v2.beta_student_details(org_id,student_id,student_code) values(oid,sid,roster_code);
      insert into mirona_v2.enrollments(org_id,student_id,class_id,started_at) values(oid,sid,group_id,now());
    end if;
  end loop;
end $$;
commit;
