-- Repair deployments where migration 0009's session_type column was skipped,
-- or where PostgREST still has a stale schema cache after migrations.
alter table public.sessions
  add column if not exists session_type text not null default 'regular_practice';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.sessions'::regclass
      and conname='sessions_session_type_check'
  ) then
    alter table public.sessions
      add constraint sessions_session_type_check
      check (session_type in ('regular_practice','special_practice','community_practice'));
  end if;
end;
$$;

notify pgrst, 'reload schema';
