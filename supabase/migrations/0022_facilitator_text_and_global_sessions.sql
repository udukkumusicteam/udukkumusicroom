-- Keep facilitator identity as display text while retaining an optional linked
-- team profile for conflict checks and facilitator-only link editing.
alter table public.batches add column if not exists facilitator_name text;
alter table public.sessions add column if not exists facilitator_name text;

update public.batches b set facilitator_name=p.full_name
from public.profiles p where p.user_id=b.facilitator_user_id and nullif(btrim(b.facilitator_name),'') is null;
update public.sessions s set facilitator_name=p.full_name
from public.profiles p where p.user_id=s.facilitator_user_id and nullif(btrim(s.facilitator_name),'') is null;

-- Special/community practice sessions are global to every active, enrolled
-- participant. Regular practice remains scoped to effective batch assignment.
create or replace function public.sync_session_participant_roster(_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session public.sessions%rowtype;v_day date;v_global boolean;
begin
  if not public.is_admin() and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Only an administrator or trusted scheduler can synchronize session rosters.' using errcode='42501';
  end if;
  select * into v_session from public.sessions where session_id=_session_id;
  if not found then raise exception 'Session not found.' using errcode='P0002';end if;
  if v_session.status<>'upcoming' then return;end if;
  v_global:=v_session.session_type in ('special_practice','community_practice');
  select (v_session.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date into v_day
  from public.batches b where b.batch_id=v_session.batch_id;

  update public.session_participants sp set roster_status='removed',reason='No longer eligible for this session date.'
  where sp.session_id=_session_id and sp.roster_status='expected' and not exists(
    select 1 from public.participants p join public.memberships m on m.participant_id=p.participant_id and m.status='active'
    where p.participant_id=sp.participant_id and p.registration_status='active' and p.administrative_status='active'
      and m.starts_on<=v_day and (m.ends_on is null or m.ends_on>=v_day)
      and not exists(select 1 from public.membership_pauses pause where pause.membership_id=m.membership_id and pause.pause_start<=v_day and (pause.actual_resume is null or v_day<pause.actual_resume))
      and not exists(select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date<=v_day)
      and (v_global or exists(select 1 from public.participant_batch_assignments a where a.participant_id=p.participant_id and a.batch_id=v_session.batch_id and a.starts_on<=v_day and (a.ends_on is null or a.ends_on>=v_day)))
  );

  insert into public.session_participants(session_id,participant_id,roster_status)
  select _session_id,p.participant_id,'expected'
  from public.participants p join public.memberships m on m.participant_id=p.participant_id and m.status='active'
  where p.registration_status='active' and p.administrative_status='active'
    and m.starts_on<=v_day and (m.ends_on is null or m.ends_on>=v_day)
    and not exists(select 1 from public.membership_pauses pause where pause.membership_id=m.membership_id and pause.pause_start<=v_day and (pause.actual_resume is null or v_day<pause.actual_resume))
    and not exists(select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date<=v_day)
    and (v_global or exists(select 1 from public.participant_batch_assignments a where a.participant_id=p.participant_id and a.batch_id=v_session.batch_id and a.starts_on<=v_day and (a.ends_on is null or a.ends_on>=v_day)))
  on conflict(session_id,participant_id) do update set roster_status='expected',reason=null
  where public.session_participants.roster_status='removed';
end;
$$;
revoke all on function public.sync_session_participant_roster(uuid) from public,anon;
grant execute on function public.sync_session_participant_roster(uuid) to authenticated,service_role;
