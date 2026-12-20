-- Migración típica de Lovable, sin adaptar.
create type public.app_role as enum ('admin','user');
create table public.profiles(id uuid primary key references auth.users(id) on delete cascade, full_name text);
create table public.user_roles(id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, role public.app_role not null);
create table public.todos(id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users(id), title text not null);
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.todos enable row level security;
create or replace function public.has_role(_user_id uuid, _role public.app_role) returns boolean language sql stable security definer set search_path = public as $$ select exists(select 1 from public.user_roles where user_id=_user_id and role=_role) $$;
create policy "own profile" on public.profiles for select to authenticated using (auth.uid() = id);
create policy "admins read roles" on public.user_roles for select to authenticated using (public.has_role(auth.uid(),'admin') or user_id = auth.uid());
create policy "own todos" on public.todos for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$ begin insert into public.profiles(id, full_name) values (new.id, new.raw_user_meta_data->>'full_name'); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into storage.buckets(id,name,public) values ('docs','docs',false);
create policy "own files read" on storage.objects for select to authenticated using (bucket_id='docs' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "own files write" on storage.objects for insert to authenticated with check (bucket_id='docs' and (storage.foldername(name))[1] = auth.uid()::text);
