-- Record member Join Now clicks as unverified join attempts only.
-- These rows are not attendance intervals and must not affect attendance or rewards.

create table if not exists public.member_meeting_join_attempts (
  attempt_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  clicked_at timestamptz not null default now()
);

create index if not exists member_meeting_join_attempts_session_time_idx
  on public.member_meeting_join_attempts(session_id, clicked_at desc);
create index if not exists member_meeting_join_attempts_participant_time_idx
  on public.member_meeting_join_attempts(participant_id, clicked_at desc);

alter table public.member_meeting_join_attempts enable row level security;
revoke all on public.member_meeting_join_attempts from anon, authenticated;
grant select on public.member_meeting_join_attempts to authenticated;

create policy member_meeting_join_attempts_read_scoped
  on public.member_meeting_join_attempts
  for select
  to authenticated
  using (
    exists (
      select 1 from public.participants p
      where p.participant_id = member_meeting_join_attempts.participant_id
        and p.auth_user_id = (select auth.uid())
    )
    or public.is_admin()
    or (
      public.has_role('facilitator'::public.app_role)
      and public.can_access_session(member_meeting_join_attempts.session_id)
    )
  );

create or replace function public.record_member_meeting_join_attempt(_session_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_participant_id uuid;
  v_attempt_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in to record a meeting link attempt.' using errcode = '42501';
  end if;

  select p.participant_id into v_participant_id
  from public.participants p
  where p.auth_user_id = (select auth.uid())
    and p.registration_status = 'active'
    and p.administrative_status = 'active';

  if v_participant_id is null then
    raise exception 'An active member account is required.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.sessions s
    join public.session_participants sp on sp.session_id = s.session_id
    where s.session_id = _session_id
      and s.status in ('upcoming', 'live')
      and sp.participant_id = v_participant_id
      and sp.roster_status in ('expected', 'completed')
  ) then
    raise exception 'This session is not assigned to your member account.' using errcode = '42501';
  end if;

  if not (
    exists (select 1 from public.session_meetings sm where sm.session_id = _session_id)
    or exists (
      select 1 from public.participant_session_meetings psm
      where psm.session_id = _session_id and psm.user_id = (select auth.uid())
    )
    or exists (
      select 1 from public.member_meeting_links mml
      where mml.user_id = (select auth.uid()) and mml.provider = 'google_meet'
    )
  ) then
    raise exception 'No meeting link is available for this session.' using errcode = 'P0002';
  end if;

  insert into public.member_meeting_join_attempts(session_id, participant_id)
  values (_session_id, v_participant_id)
  returning attempt_id into v_attempt_id;

  return v_attempt_id;
end;
$$;

revoke all on function public.record_member_meeting_join_attempt(uuid) from public, anon;
grant execute on function public.record_member_meeting_join_attempt(uuid) to authenticated;
