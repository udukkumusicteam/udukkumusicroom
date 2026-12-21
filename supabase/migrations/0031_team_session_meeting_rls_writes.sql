-- Let authorized team users save meeting links with their authenticated session,
-- avoiding reliance on the server-side service-role key for routine edits.
-- Administrators may manage all session links; facilitators may manage only links
-- for sessions assigned to them. Members retain their existing scoped read policies.

grant select, insert, update, delete on public.session_meetings to authenticated;

drop policy if exists session_meetings_team_manage on public.session_meetings;
create policy session_meetings_team_manage
  on public.session_meetings
  for all
  to authenticated
  using (
    public.is_admin()
    or (
      public.has_role('facilitator'::public.app_role)
      and exists (
        select 1
        from public.sessions s
        where s.session_id = session_meetings.session_id
          and s.facilitator_user_id = (select auth.uid())
      )
    )
  )
  with check (
    public.is_admin()
    or (
      public.has_role('facilitator'::public.app_role)
      and exists (
        select 1
        from public.sessions s
        where s.session_id = session_meetings.session_id
          and s.facilitator_user_id = (select auth.uid())
      )
    )
  );
