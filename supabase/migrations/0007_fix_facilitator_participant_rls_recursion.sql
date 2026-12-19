-- Avoid recursive RLS evaluation between participants and participant_batch_assignments.
-- Facilitator membership checks run as the function owner, so the policy does not
-- recursively re-enter either table's row policies while checking assignments.
create or replace function public.is_assigned_facilitator_for_participant(_participant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('facilitator'::public.app_role)
    and exists (
      select 1
      from public.participant_batch_assignments a
      join public.batches b on b.batch_id = a.batch_id
      where a.participant_id = _participant_id
        and b.facilitator_user_id = (select auth.uid())
        and a.starts_on <= current_date
        and (a.ends_on is null or a.ends_on >= current_date)
    );
$$;

revoke all on function public.is_assigned_facilitator_for_participant(uuid) from public, anon;
grant execute on function public.is_assigned_facilitator_for_participant(uuid) to authenticated;

drop policy if exists participants_read_scoped on public.participants;
create policy participants_read_scoped on public.participants for select to authenticated using (
  public.is_admin()
  or public.has_role('community_growth'::public.app_role)
  or (
    public.has_role('facilitator'::public.app_role)
    and (
      public.is_assigned_facilitator_for_user(auth_user_id)
      or public.is_assigned_facilitator_for_participant(participant_id)
    )
  )
);
