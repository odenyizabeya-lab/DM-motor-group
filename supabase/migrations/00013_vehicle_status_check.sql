-- 00013_vehicle_status_check.sql
-- The vehicles.status CHECK constraint only allows the original four values,
-- so setting a vehicle to 'coming_soon' (or 'under_verification') fails in
-- production with error 23514 even though the API accepts those statuses.
-- Run this once in the Supabase SQL Editor.
do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    where rel.relname = 'vehicles' and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.vehicles drop constraint %I', r.conname);
  end loop;
  alter table public.vehicles
    add constraint vehicles_status_check
    check (status in ('draft','published','reserved','sold','coming_soon','under_verification'));
end $$;
