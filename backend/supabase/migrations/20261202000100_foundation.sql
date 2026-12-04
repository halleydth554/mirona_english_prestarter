-- Phase 2D review artifact. Run only on an explicitly selected disposable database.
-- This file is outside the migration directory. No legacy schema or data is accessed.
begin;

create schema mirona_v2;
revoke all on schema mirona_v2 from public;
set local search_path = mirona_v2, pg_catalog;

create type account_status as enum ('active', 'inactive');
create type release_status as enum ('draft', 'in_review', 'published', 'archived');
create type media_status as enum ('draft', 'in_review', 'approved', 'rejected');
create type organization_role as enum ('student', 'teacher', 'admin');

create table organizations (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(trim(name)) between 1 and 120),
  locale text not null default 'en-US'
);
create table profiles (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(),
  auth_subject uuid, display_name text not null check (length(trim(display_name)) between 1 and 80),
  status account_status not null default 'active',
  primary key (org_id, id), unique (org_id, auth_subject)
);
create table user_roles (
  org_id uuid, profile_id uuid, role organization_role, granted_at timestamptz not null default now(),
  granted_by uuid,
  primary key (org_id, profile_id, role),
  foreign key (org_id, profile_id) references profiles(org_id, id),
  foreign key (org_id, granted_by) references profiles(org_id, id)
);
create table staff_permissions (
  org_id uuid, profile_id uuid, permission text, granted_by uuid not null, granted_at timestamptz not null default now(),
  primary key (org_id, profile_id, permission),
  foreign key (org_id, profile_id) references profiles(org_id, id),
  foreign key (org_id, granted_by) references profiles(org_id, id)
);
create table students (
  org_id uuid, id uuid,
  primary key (org_id, id), foreign key (org_id, id) references profiles(org_id, id)
);
create table teachers (
  org_id uuid, id uuid,
  primary key (org_id, id), foreign key (org_id, id) references profiles(org_id, id)
);
create table classes (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 80),
  code text not null check (code ~ '^[A-Z0-9-]{1,16}$'), status account_status not null default 'active',
  primary key (org_id, id), unique (org_id, code)
);
create table enrollments (
  org_id uuid, id uuid default gen_random_uuid(), student_id uuid not null, class_id uuid not null,
  started_at timestamptz not null, ended_at timestamptz, check (ended_at is null or ended_at >= started_at),
  primary key (org_id, id), unique (org_id, id, student_id, class_id),
  foreign key (org_id, student_id) references students(org_id, id),
  foreign key (org_id, class_id) references classes(org_id, id)
);
create unique index enrollments_one_open on enrollments(org_id, student_id) where ended_at is null;
create index enrollments_roster on enrollments(org_id, class_id, started_at, student_id);
create table teacher_class_assignments (
  org_id uuid, id uuid default gen_random_uuid(), teacher_id uuid not null, class_id uuid not null,
  started_at timestamptz not null, ended_at timestamptz, check (ended_at is null or ended_at >= started_at),
  primary key (org_id, id),
  foreign key (org_id, teacher_id) references teachers(org_id, id),
  foreign key (org_id, class_id) references classes(org_id, id)
);
create unique index teacher_class_one_open on teacher_class_assignments(org_id, teacher_id, class_id) where ended_at is null;
create index teacher_class_by_class on teacher_class_assignments(org_id, class_id, ended_at);

create table curricula (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), title text not null,
  display_order integer not null check (display_order > 0),
  primary key (org_id, id), unique (org_id, slug)
);
create table courses (
  org_id uuid, id uuid default gen_random_uuid(), curriculum_id uuid not null,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), title text not null,
  display_order integer not null check (display_order > 0),
  primary key (org_id, id), unique (org_id, curriculum_id, slug),
  foreign key (org_id, curriculum_id) references curricula(org_id, id)
);
create table units (
  org_id uuid, id uuid default gen_random_uuid(), course_id uuid not null,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), title text not null,
  display_order integer not null check (display_order > 0),
  primary key (org_id, id), unique (org_id, course_id, slug),
  foreign key (org_id, course_id) references courses(org_id, id)
);
create table lessons (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(), live_version_id uuid,
  primary key (org_id, id)
);
create table lesson_placements (
  org_id uuid, unit_id uuid, slug text check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), lesson_id uuid not null,
  display_order integer not null check (display_order > 0),
  primary key (org_id, unit_id, slug),
  foreign key (org_id, unit_id) references units(org_id, id),
  foreign key (org_id, lesson_id) references lessons(org_id, id)
);
create index lesson_placements_display on lesson_placements(org_id, unit_id, display_order, lesson_id);
create table lesson_versions (
  org_id uuid, id uuid default gen_random_uuid(), lesson_id uuid not null, version integer not null check (version > 0),
  status release_status not null default 'draft', title text not null, summary text not null,
  payload jsonb not null default '{}' check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(), created_by uuid not null,
  primary key (org_id, id), unique (org_id, lesson_id, version), unique (org_id, lesson_id, id),
  foreign key (org_id, lesson_id) references lessons(org_id, id),
  foreign key (org_id, created_by) references profiles(org_id, id)
);
create unique index lessons_one_live on lesson_versions(org_id, lesson_id) where status = 'published';
create unique index lessons_one_working on lesson_versions(org_id, lesson_id) where status in ('draft', 'in_review');
alter table lessons add foreign key (org_id, id, live_version_id) references lesson_versions(org_id, lesson_id, id);
create table lesson_publications (
  org_id uuid, id uuid default gen_random_uuid(), lesson_version_id uuid not null,
  action text not null check (action in ('published', 'archived', 'superseded')),
  actor_id uuid not null, happened_at timestamptz not null default now(),
  primary key (org_id, id),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, actor_id) references profiles(org_id, id)
);
create table activities (
  org_id uuid, lesson_version_id uuid, activity_key text, registry_key text not null,
  display_order integer not null check (display_order > 0),
  configuration jsonb not null default '{}' check (jsonb_typeof(configuration) = 'object'),
  primary key (org_id, lesson_version_id, activity_key),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id)
);
create table learning_items (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(),
  kind text not null check (kind in ('vocabulary', 'grammar')), locale text not null, stable_key text not null,
  primary key (org_id, id), unique (org_id, kind, locale, stable_key)
);
create table learning_item_versions (
  org_id uuid, id uuid default gen_random_uuid(), item_id uuid not null, version integer not null check (version > 0),
  status release_status not null default 'draft', content jsonb not null check (jsonb_typeof(content) = 'object'),
  primary key (org_id, id), unique (org_id, item_id, version),
  foreign key (org_id, item_id) references learning_items(org_id, id)
);
create table lesson_learning_items (
  org_id uuid, lesson_version_id uuid, item_version_id uuid,
  primary key (org_id, lesson_version_id, item_version_id),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, item_version_id) references learning_item_versions(org_id, id)
);
create table questions (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(), external_key text not null,
  primary key (org_id, id), unique (org_id, external_key)
);
create table question_versions (
  org_id uuid, id uuid default gen_random_uuid(), question_id uuid not null, version integer not null check (version > 0),
  status release_status not null default 'draft', registry_key text not null, skill_key text not null,
  difficulty text not null check (difficulty in ('starter', 'practice', 'challenge')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (org_id, id), unique (org_id, question_id, version),
  foreign key (org_id, question_id) references questions(org_id, id)
);
create index question_review_queue on question_versions(org_id, status, registry_key, skill_key, difficulty);
create table lesson_questions (
  org_id uuid, lesson_version_id uuid, question_version_id uuid,
  primary key (org_id, lesson_version_id, question_version_id),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, question_version_id) references question_versions(org_id, id)
);
create index lesson_questions_reverse on lesson_questions(org_id, question_version_id);
create table question_learning_items (
  org_id uuid, question_version_id uuid, item_version_id uuid,
  primary key (org_id, question_version_id, item_version_id),
  foreign key (org_id, question_version_id) references question_versions(org_id, id),
  foreign key (org_id, item_version_id) references learning_item_versions(org_id, id)
);
create table media_assets (
  org_id uuid references organizations(id), id uuid default gen_random_uuid(),
  kind text not null check (kind in ('image', 'audio')), content_type text not null,
  bucket text not null, object_key text not null, bytes bigint not null check (bytes > 0),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  source text not null, license text not null, status media_status not null default 'draft',
  primary key (org_id, id), unique (bucket, object_key)
);
create table lesson_media (
  org_id uuid, lesson_version_id uuid, asset_id uuid, usage_key text,
  primary key (org_id, lesson_version_id, asset_id, usage_key),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, asset_id) references media_assets(org_id, id)
);
create index lesson_media_usage on lesson_media(org_id, asset_id);
create table audio_assets (
  org_id uuid, lesson_version_id uuid, audio_id text, speed text check (speed in ('normal', 'slow')),
  media_id uuid not null, cue_text text not null, locale text not null, voice_id text not null,
  cue_kind text not null check (cue_kind in ('word', 'sentence', 'letter-name', 'phoneme')),
  speaking_rate numeric not null check (speaking_rate > 0), status media_status not null default 'draft',
  primary key (org_id, lesson_version_id, audio_id, speed),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, media_id) references media_assets(org_id, id)
);

create table assignments (
  org_id uuid, id uuid default gen_random_uuid(), class_id uuid not null, lesson_version_id uuid not null,
  teacher_id uuid not null, created_at timestamptz not null default now(), due_date date,
  primary key (org_id, id), unique (org_id, id, class_id, lesson_version_id), unique (org_id, id, lesson_version_id),
  foreign key (org_id, class_id) references classes(org_id, id),
  foreign key (org_id, lesson_version_id) references lesson_versions(org_id, id),
  foreign key (org_id, teacher_id) references teachers(org_id, id)
);
create index assignments_reporting on assignments(org_id, class_id, created_at, lesson_version_id);
create table assignment_activities (
  org_id uuid, assignment_id uuid, lesson_version_id uuid, activity_key text,
  primary key (org_id, assignment_id, activity_key),
  foreign key (org_id, assignment_id, lesson_version_id) references assignments(org_id, id, lesson_version_id),
  foreign key (org_id, lesson_version_id, activity_key) references activities(org_id, lesson_version_id, activity_key)
);
create table learning_sessions (
  org_id uuid, id uuid, student_id uuid not null, lesson_version_id uuid not null, activity_key text not null,
  enrollment_id uuid, class_id uuid, assignment_id uuid,
  scoring_version text not null, revision integer not null default 0 check (revision >= 0),
  started_at timestamptz not null, completed_at timestamptz,
  check (completed_at is null or completed_at >= started_at),
  check ((class_id is null) = (enrollment_id is null) and (assignment_id is null or class_id is not null)),
  primary key (org_id, id), unique (org_id, id, lesson_version_id),
  foreign key (org_id, student_id) references students(org_id, id),
  foreign key (org_id, lesson_version_id, activity_key) references activities(org_id, lesson_version_id, activity_key),
  foreign key (org_id, enrollment_id, student_id, class_id) references enrollments(org_id, id, student_id, class_id),
  foreign key (org_id, assignment_id, class_id, lesson_version_id) references assignments(org_id, id, class_id, lesson_version_id),
  foreign key (org_id, assignment_id, activity_key) references assignment_activities(org_id, assignment_id, activity_key)
);
create index sessions_student_period on learning_sessions(org_id, student_id, started_at);
create index sessions_class_period on learning_sessions(org_id, class_id, started_at, lesson_version_id);
create table answer_attempts (
  org_id uuid, id uuid, session_id uuid not null, lesson_version_id uuid not null, question_version_id uuid not null,
  question_ordinal integer not null check (question_ordinal > 0), attempt_ordinal integer not null check (attempt_ordinal > 0),
  correct boolean not null, selection jsonb not null, answered_at timestamptz not null,
  primary key (org_id, id), unique (org_id, session_id, question_ordinal, attempt_ordinal),
  foreign key (org_id, session_id, lesson_version_id) references learning_sessions(org_id, id, lesson_version_id),
  foreign key (org_id, lesson_version_id, question_version_id) references lesson_questions(org_id, lesson_version_id, question_version_id)
);
create index attempts_question on answer_attempts(org_id, question_version_id, answered_at);
create table teacher_comments (
  org_id uuid, id uuid default gen_random_uuid(), enrollment_id uuid not null,
  teacher_id uuid not null, body text not null check (length(trim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (org_id, id),
  foreign key (org_id, enrollment_id) references enrollments(org_id, id),
  foreign key (org_id, teacher_id) references teachers(org_id, id)
);
create index comments_enrollment on teacher_comments(org_id, enrollment_id, created_at);
create table audit_events (
  org_id uuid, id uuid default gen_random_uuid(), actor_id uuid not null,
  action text not null, resource_type text not null, resource_id uuid not null,
  request_id uuid, happened_at timestamptz not null default now(),
  primary key (org_id, id),
  foreign key (org_id, actor_id) references profiles(org_id, id)
);
create index audit_events_org_time on audit_events(org_id, happened_at desc);

-- Fail closed for non-owners. Phase 2E will introduce scoped grants and policies.
revoke all on all tables in schema mirona_v2 from public;
do $$
declare table_name text;
begin
  for table_name in select tablename from pg_catalog.pg_tables where schemaname = 'mirona_v2' loop
    execute format('alter table mirona_v2.%I enable row level security', table_name);
  end loop;
end $$;
commit;
