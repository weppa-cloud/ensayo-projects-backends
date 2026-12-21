-- Cada usuario de Better Auth existe también en auth.users (llaves foráneas y triggers de Lovable).
create or replace function better_auth.sync_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then delete from auth.users where id = old.id::uuid; return old; end if;
  insert into auth.users(id, email, raw_user_meta_data) values (new.id::uuid, new.email, jsonb_build_object('full_name', new.name))
  on conflict (id) do update set email = excluded.email, raw_user_meta_data = excluded.raw_user_meta_data;
  return new;
end $$;
create or replace trigger sync_user after insert or update or delete on better_auth."user" for each row execute function better_auth.sync_user();
