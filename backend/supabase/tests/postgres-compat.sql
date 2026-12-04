-- Disposable PostgreSQL contract shim. It never creates application JWTs.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key, email text not null, invited_at timestamptz, email_confirmed_at timestamptz
);
create table auth.sessions (
  id uuid primary key, user_id uuid not null references auth.users(id), created_at timestamptz not null, not_after timestamptz
);
create function auth.jwt() returns jsonb language sql stable
as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable
as $$ select (auth.jwt()->>'sub')::uuid $$;
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean not null, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null
);
alter table storage.objects enable row level security;
create function storage.allow_any_operation(operations text[]) returns boolean language sql stable
as $$ select coalesce(current_setting('test.storage_operation', true) = any(operations), false) $$;
grant usage on schema storage to anon,authenticated;
grant select,insert,update,delete on storage.objects to anon,authenticated;
-- Exercise restrictive policies even in the presence of a permissive policy.
create policy permissive_legacy_fixture on storage.objects for all to anon,authenticated using (true) with check (true);
