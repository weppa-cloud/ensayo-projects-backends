-- Imita lo que las migraciones de Supabase dan por hecho. Idempotente.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create role authenticator login noinherit; grant anon, authenticated to authenticator;
  end if;
end $$;
create schema if not exists auth; create schema if not exists storage; create schema if not exists better_auth;
create table if not exists auth.users(id uuid primary key, email text unique, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub', '')::uuid $$;
create or replace function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role', 'anon') $$;
create table if not exists storage.buckets(id text primary key, name text, public boolean default false);
create table if not exists storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text not null, owner uuid, created_at timestamptz default now(), unique(bucket_id, name));
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'),1)-1] $$;
create table if not exists better_auth.app_migrations(name text primary key);
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
