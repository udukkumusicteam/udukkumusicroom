-- Member batch and session reads must follow the canonical participant assignment
-- model, not only the legacy batch_members table keyed directly to auth user IDs.
-- Preserve legacy membership behavior while allowing authenticated members to see
-- only their own currently-effective participant_batch_assignments.

create or replace function public.is_current_user_in_batch(
  _batch_id uuid,
  _at timestamptz default now()
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.batch_members bm
    where bm.batch_id = _batch_id
      and bm.user_id = (select auth.uid())
      and bm.starts_on <= (_at at time zone 'Asia/Kolkata')::date
      and (bm.ends_on is null or bm.ends_on >= (_at at time zone 'Asia/Kolkata')::date)
  )
  or exists (
    select 1
    from public.participants p
    join public.participant_batch_assignments a
      on a.participant_id = p.participant_id
    where p.auth_user_id = (select auth.uid())
      and a.batch_id = _batch_id
      and a.assignment_status = 'active'
      and a.starts_on <= (_at at time zone 'Asia/Kolkata')::date
      and (a.ends_on is null or a.ends_on >= (_at at time zone 'Asia/Kolkata')::date)
  );
$$;

revoke all on function public.is_current_user_in_batch(uuid, timestamptz) from public, anon;
grant execute on function public.is_current_user_in_batch(uuid, timestamptz) to authenticated;
