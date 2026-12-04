begin;
create table mirona_v2.beta_gate (
  org_id uuid primary key references mirona_v2.organizations(id),
  assignments_enabled boolean not null default false,
  constraint beta_playback_pending check (not assignments_enabled)
);
create table mirona_v2.beta_reviewed_lessons (
  org_id uuid, version_id uuid, lesson_number integer not null check (lesson_number > 0),
  approved_by uuid not null, approved_at timestamptz not null default now(),
  primary key (org_id,version_id),
  foreign key (org_id,version_id) references mirona_v2.lesson_versions(org_id,id),
  foreign key (org_id,approved_by) references mirona_v2.profiles(org_id,id)
);
create table mirona_v2.beta_reviewed_exercises (
  org_id uuid, version_id uuid, exercise text check (exercise ~ '^[a-z][a-z-]{1,60}$'),
  primary key (org_id,version_id,exercise),
  foreign key (org_id,version_id) references mirona_v2.beta_reviewed_lessons(org_id,version_id)
);
create table mirona_v2.beta_student_details (
  org_id uuid, student_id uuid, student_code text not null check (student_code ~ '^[A-Z0-9-]{4,16}$'),
  avatar_id text not null default 'milo',
  primary key(org_id,student_id), unique(org_id,student_code),
  foreign key (org_id,student_id) references mirona_v2.students(org_id,id)
);
create table mirona_v2.beta_assignment_versions (
  org_id uuid, class_id uuid, lesson_id uuid, revision integer check (revision > 0),
  lesson_version_id uuid not null, challenges jsonb not null check (jsonb_typeof(challenges)='array'),
  published boolean not null default false, created_at timestamptz not null default now(), created_by uuid not null,
  primary key (org_id,class_id,lesson_id,revision),
  foreign key (org_id,class_id) references mirona_v2.classes(org_id,id),
  foreign key (org_id,lesson_id,lesson_version_id) references mirona_v2.lesson_versions(org_id,lesson_id,id),
  foreign key (org_id,created_by) references mirona_v2.profiles(org_id,id)
);
alter table mirona_v2.beta_gate enable row level security;
alter table mirona_v2.beta_reviewed_lessons enable row level security;
alter table mirona_v2.beta_reviewed_exercises enable row level security;
alter table mirona_v2.beta_student_details enable row level security;
alter table mirona_v2.beta_assignment_versions enable row level security;
revoke all on mirona_v2.beta_gate,mirona_v2.beta_reviewed_lessons,mirona_v2.beta_reviewed_exercises,
  mirona_v2.beta_student_details,mirona_v2.beta_assignment_versions from public,anon,authenticated,service_role;

create function mirona_api.beta_worlds(p_org uuid) returns jsonb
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
  where x.lesson_slug in ('alphabet-island','number-express','little-artist-studio') and mirona_v2.actor(p_org) is not null
$$;

create function mirona_api.beta_student_home(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare sid uuid:=mirona_v2.actor(p_org); group_id uuid; group_name text;
begin
  if not mirona_v2.own_student(p_org,sid) then raise exception 'Access denied' using errcode='42501'; end if;
  select c.id,c.title into group_id,group_name from mirona_v2.enrollments e join mirona_v2.classes c
    on c.org_id=e.org_id and c.id=e.class_id and c.status='active'
    where e.org_id=p_org and e.student_id=sid and e.started_at<=now() and (e.ended_at is null or e.ended_at>now())
    order by e.started_at desc limit 1;
  return jsonb_build_object('class_name',group_name,'assignments_enabled',false,'worlds',
    case when group_id is null then '[]'::jsonb else mirona_api.beta_worlds(p_org) end);
end $$;

create function mirona_api.beta_explore(p_org uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists(select 1 from jsonb_array_elements(mirona_api.beta_worlds(p_org)) as w where w->>'version_id'=p_version::text)
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  if mirona_v2.own_student(p_org,mirona_v2.actor(p_org)) and mirona_api.beta_student_home(p_org)->>'class_name' is null
    then raise exception 'Lesson unavailable' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',i.stable_key,'text',v.content->>'text',
    'example',v.content->>'example')) order by case when i.kind='vocabulary' then 0 else 1 end,
    case when v.content->>'order' ~ '^[0-9]{1,4}$' then (v.content->>'order')::integer else 9999 end,i.stable_key),'[]'::jsonb)
    from mirona_v2.lesson_learning_items li join mirona_v2.learning_item_versions v on v.org_id=li.org_id and v.id=li.item_version_id
    join mirona_v2.learning_items i on i.org_id=v.org_id and i.id=v.item_id
    where li.org_id=p_org and li.lesson_version_id=p_version and v.status='published' and i.locale='en-US'
      and jsonb_typeof(v.content->'text')='string' and length(v.content->>'text') between 1 and 512);
end $$;

create function mirona_api.beta_roster(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'roster:read'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'display_name',p.display_name,'status',p.status,
    'student_code',d.student_code) order by p.display_name,p.id),'[]'::jsonb)
    from mirona_v2.enrollments e join mirona_v2.profiles p on p.org_id=e.org_id and p.id=e.student_id
    left join mirona_v2.beta_student_details d on d.org_id=e.org_id and d.student_id=e.student_id
    where e.org_id=p_org and e.class_id=p_class and e.started_at<=now() and (e.ended_at is null or e.ended_at>now()));
end $$;

create function mirona_api.beta_rename_student(p_org uuid,p_student uuid,p_name text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not (mirona_v2.admin_grant(p_org,'roster:write') or exists(
      select 1 from mirona_v2.enrollments e where e.org_id=p_org and e.student_id=p_student
        and e.started_at<=now() and (e.ended_at is null or e.ended_at>now()) and mirona_v2.teacher_class(p_org,e.class_id)))
    then raise exception 'Access denied' using errcode='42501'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 80 then raise exception 'Invalid name' using errcode='22023'; end if;
  update mirona_v2.profiles p set display_name=trim(p_name) where p.org_id=p_org and p.id=p_student
    and exists(select 1 from mirona_v2.students s where s.org_id=p.org_id and s.id=p.id);
  if not found then raise exception 'Learner unavailable' using errcode='22023'; end if;
  perform mirona_v2.record_event(p_org,'beta_student_renamed','student',p_student);
end $$;

create function mirona_api.beta_add_student(p_org uuid,p_class uuid,p_name text,p_code text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare sid uuid;
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'roster:write'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  if p_name is null or length(trim(p_name)) not between 1 and 80 or p_code is null or upper(trim(p_code)) !~ '^[A-Z0-9-]{4,16}$'
    then raise exception 'Invalid student' using errcode='22023'; end if;
  perform 1 from mirona_v2.classes c where c.org_id=p_org and c.id=p_class and c.status='active' for update;
  if not found then raise exception 'Class unavailable' using errcode='22023'; end if;
  insert into mirona_v2.profiles(org_id,display_name,status) values(p_org,trim(p_name),'inactive') returning id into sid;
  insert into mirona_v2.students(org_id,id) values(p_org,sid);
  insert into mirona_v2.beta_student_details(org_id,student_id,student_code) values(p_org,sid,upper(trim(p_code)));
  insert into mirona_v2.enrollments(org_id,student_id,class_id,started_at) values(p_org,sid,p_class,now());
  perform mirona_v2.record_event(p_org,'beta_student_added','student',sid);
  return sid;
end $$;

create function mirona_api.beta_results(p_org uuid,p_class uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (mirona_v2.teacher_class(p_org,p_class) or mirona_v2.admin_grant(p_org,'reports:export'))
    then raise exception 'Access denied' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.started_at desc,x.session_id),'[]'::jsonb) from (
    select s.id as session_id,p.display_name,v.title as lesson,s.started_at,s.completed_at,
      count(a.id) filter(where a.attempt_ordinal=1) as attempts,
      count(a.id) filter(where a.attempt_ordinal=1 and a.correct) as first_correct
    from mirona_v2.learning_sessions s join mirona_v2.profiles p on p.org_id=s.org_id and p.id=s.student_id
    join mirona_v2.lesson_versions v on v.org_id=s.org_id and v.id=s.lesson_version_id
    join mirona_v2.beta_reviewed_lessons b on b.org_id=v.org_id and b.version_id=v.id
    left join mirona_v2.answer_attempts a on a.org_id=s.org_id and a.session_id=s.id
    where s.org_id=p_org and s.class_id=p_class and s.scoring_version='choice-v1'
    group by s.org_id,s.id,p.display_name,v.title order by s.started_at desc,s.id limit 200
  ) x);
end $$;

create function mirona_v2.beta_eligible_counts(p_org uuid,p_version uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(exercise,n),'{}'::jsonb) from (
    select e.exercise,count(distinct q.payload->>'contentKey') n from mirona_v2.beta_reviewed_exercises e
    join mirona_v2.lesson_questions lq on lq.org_id=e.org_id and lq.lesson_version_id=e.version_id
    join mirona_v2.question_versions q on q.org_id=lq.org_id and q.id=lq.question_version_id and q.registry_key=e.exercise
    where e.org_id=p_org and e.version_id=p_version and q.status='published' and length(q.payload->>'contentKey')>0
    and ((e.exercise not in ('listen-and-choose','listen-and-count','listen-and-do') and
      coalesce(q.payload#>>'{audio,required}','false')='false') or
      ((select count(*) from mirona_v2.audio_assets a join mirona_v2.media_assets m on m.org_id=a.org_id and m.id=a.media_id
        where a.org_id=p_org and a.lesson_version_id=p_version and a.audio_id=q.payload#>>'{audio,id}'
          and a.status='approved' and m.status='approved' and m.kind='audio' and a.speed in ('normal','slow'))=2))
    group by e.exercise
  ) counts
$$;

create function mirona_api.beta_assignment_editor(p_org uuid,p_class uuid,p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare lesson uuid;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_api.beta_worlds(p_org)) w where w->>'version_id'=p_version::text;
  if lesson is null then raise exception 'Lesson unavailable' using errcode='22023'; end if;
  return jsonb_build_object('available',mirona_v2.beta_eligible_counts(p_org,p_version),'can_publish',false,'versions',
    coalesce((select jsonb_agg(jsonb_build_object('revision',a.revision,'published',a.published,
      'lesson_version_id',a.lesson_version_id,'challenges',a.challenges) order by a.revision desc)
    from mirona_v2.beta_assignment_versions a where a.org_id=p_org and a.class_id=p_class and a.lesson_id=lesson),'[]'::jsonb));
end $$;

create function mirona_api.beta_save_assignment(p_org uuid,p_class uuid,p_version uuid,p_expected int,p_challenges jsonb,p_publish boolean)
returns integer language plpgsql security definer set search_path = ''
as $$
declare lesson uuid; revision_now int; counts jsonb; challenge jsonb; exercise text; requested int;
begin
  if not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Access denied' using errcode='42501'; end if;
  if p_publish is distinct from false then raise exception 'Publishing not enabled' using errcode='42501'; end if;
  perform 1 from mirona_v2.classes c where c.org_id=p_org and c.id=p_class and c.status='active' for update;
  if not found or not mirona_v2.teacher_class(p_org,p_class) then raise exception 'Class unavailable' using errcode='42501'; end if;
  select (w->>'lesson_id')::uuid into lesson from jsonb_array_elements(mirona_api.beta_worlds(p_org)) w where w->>'version_id'=p_version::text;
  if lesson is null then raise exception 'Lesson unavailable' using errcode='22023'; end if;
  if jsonb_typeof(p_challenges) is distinct from 'array' then raise exception 'Invalid challenges' using errcode='22023'; end if;
  if jsonb_array_length(p_challenges) not between 1 and 32 then raise exception 'Invalid challenges' using errcode='22023'; end if;
  counts := mirona_v2.beta_eligible_counts(p_org,p_version);
  for challenge in select value from jsonb_array_elements(p_challenges) loop
    exercise := challenge->>'exercise';
    if jsonb_typeof(challenge) is distinct from 'object' or jsonb_typeof(challenge->'exercise') is distinct from 'string'
      or jsonb_typeof(challenge->'count') is distinct from 'number' or challenge->>'count' !~ '^[1-9][0-9]{0,2}$'
      or challenge - array['exercise','count'] <> '{}'::jsonb then raise exception 'Invalid challenge' using errcode='22023'; end if;
    requested := (challenge->>'count')::int;
    if requested>100 or requested>coalesce((counts->>exercise)::int,0) then raise exception 'Insufficient eligible questions' using errcode='22023'; end if;
  end loop;
  select coalesce(max(a.revision),0) into revision_now from mirona_v2.beta_assignment_versions a
    where a.org_id=p_org and a.class_id=p_class and a.lesson_id=lesson;
  if revision_now is distinct from p_expected then raise exception 'Configuration changed' using errcode='40001'; end if;
  insert into mirona_v2.beta_assignment_versions(org_id,class_id,lesson_id,revision,lesson_version_id,challenges,created_by)
    values(p_org,p_class,lesson,revision_now+1,p_version,p_challenges,mirona_v2.actor(p_org));
  perform mirona_v2.record_event(p_org,'beta_assignment_drafted','lesson',lesson);
  return revision_now+1;
end $$;
revoke all on function mirona_v2.beta_eligible_counts(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function mirona_api.beta_worlds(uuid),mirona_api.beta_student_home(uuid),mirona_api.beta_explore(uuid,uuid),
  mirona_api.beta_roster(uuid,uuid),mirona_api.beta_rename_student(uuid,uuid,text),mirona_api.beta_assignment_editor(uuid,uuid,uuid),
  mirona_api.beta_add_student(uuid,uuid,text,text),mirona_api.beta_results(uuid,uuid),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function mirona_api.beta_worlds(uuid),mirona_api.beta_student_home(uuid),mirona_api.beta_explore(uuid,uuid),
  mirona_api.beta_roster(uuid,uuid),mirona_api.beta_rename_student(uuid,uuid,text),mirona_api.beta_assignment_editor(uuid,uuid,uuid),
  mirona_api.beta_add_student(uuid,uuid,text,text),mirona_api.beta_results(uuid,uuid),
  mirona_api.beta_save_assignment(uuid,uuid,uuid,int,jsonb,boolean) to authenticated;
commit;
