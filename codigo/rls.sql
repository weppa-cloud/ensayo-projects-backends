-- Después de las migraciones: nada en public queda abierto por olvido.
do $$ declare r record; begin
  -- Tabla sin RLS: se enciende. Sin políticas, anon y authenticated no ven ni escriben nada.
  for r in select c.oid::regclass t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity loop
    execute format('alter table %s enable row level security', r.t);
    raise notice 'RLS encendido en %', r.t;
  end loop;
  -- Las vistas sin security_invoker y las materializadas se saltan RLS: se les quita el acceso.
  for r in select c.oid::regclass t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and (c.relkind in ('m', 'f') or (c.relkind = 'v'
      and not coalesce(c.reloptions && array['security_invoker=true', 'security_invoker=on'], false))) loop
    execute format('revoke all on %s from anon, authenticated', r.t);
  end loop;
end $$;
