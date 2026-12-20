-- Extend the existing attendance source of truth rather than creating parallel records.
-- Legacy user_id/status fields remain for compatibility; canonical participant and membership IDs
-- are populated wherever the historical relationship is unambiguous.

alter table public.sessions
  add column if not exists actual_started_at timestamptz,
  add column if not exists actual_ended_at timestamptz,
  add column if not exists attendance_review_status text not null default 'not_started'
    check (attendance_review_status in ('not_started','in_progress','pending_verification','completed','needs_review'));

insert into public.session_participants(session_id,participant_id,roster_status)
select s.session_id,p.participant_id,'expected'
from public.sessions s
join public.batches b on b.batch_id=s.batch_id
join public.participants p on p.registration_status='active' and p.administrative_status='active'
join public.participant_batch_assignments a on a.participant_id=p.participant_id and a.batch_id=s.batch_id
join public.memberships m on m.participant_id=p.participant_id and m.status='active'
where s.status='upcoming' and s.starts_at>now()
  and a.starts_on <= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date
  and (a.ends_on is null or a.ends_on >= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date)
  and m.starts_on <= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date
  and (m.ends_on is null or m.ends_on >= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date)
  and not exists(select 1 from public.membership_pauses pause where pause.membership_id=m.membership_id
    and pause.pause_start <= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date
    and (pause.actual_resume is null or (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date < pause.actual_resume))
  and not exists(select 1 from public.membership_cancellations c where c.membership_id=m.membership_id
    and c.effective_date <= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date)
on conflict(session_id,participant_id) do nothing;

alter table public.attendance
  alter column user_id drop not null,
  add column if not exists membership_id uuid references public.memberships(membership_id) on delete restrict,
  add column if not exists attendance_detail_status text not null default 'pending_verification'
    check (attendance_detail_status in ('present','absent','late','left_early','pending_verification','excused')),
  add column if not exists verification_status text not null default 'not_verified'
    check (verification_status in ('not_verified','pending_verification','verified','needs_review','rejected')),
  add column if not exists cashback_qualification_status text not null default 'pending_review'
    check (cashback_qualification_status in ('not_evaluated','pending_review','qualifies','does_not_qualify','needs_review')),
  add column if not exists camera_verification_status text not null default 'not_available'
    check (camera_verification_status in ('not_available','facilitator_reported','verified','needs_review'));

update public.attendance a
set attendance_detail_status = case a.status::text
      when 'valid' then 'present'
      when 'absent' then 'absent'
      when 'disputed' then 'pending_verification'
      when 'invalid' then 'pending_verification'
      else 'pending_verification'
    end,
    verification_status = case a.status::text
      when 'valid' then 'verified'
      when 'invalid' then 'needs_review'
      when 'disputed' then 'needs_review'
      else 'not_verified'
    end,
    cashback_qualification_status = case a.status::text
      when 'valid' then 'pending_review'
      when 'invalid' then 'does_not_qualify'
      else 'pending_review'
    end
where a.attendance_detail_status = 'pending_verification'
  and a.verification_status = 'not_verified';

update public.attendance a
set membership_id = (
  select mm.membership_id
  from public.sessions s
  join public.batches b on b.batch_id=s.batch_id
  join public.memberships mm on mm.participant_id = a.participant_id
    and mm.starts_on <= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date
    and (mm.ends_on is null or mm.ends_on >= (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date)
  where s.session_id = a.session_id
  order by mm.starts_on desc
  limit 1
)
where a.membership_id is null and a.participant_id is not null;

alter table public.attendance_intervals
  alter column user_id drop not null,
  add column if not exists attendance_id uuid references public.attendance(attendance_id) on delete restrict;
update public.attendance_intervals ai
set attendance_id = a.attendance_id
from public.attendance a
where ai.attendance_id is null
  and ai.session_id = a.session_id
  and ai.user_id = a.user_id;

create index if not exists attendance_participant_session_idx
  on public.attendance(participant_id, session_id) where participant_id is not null;
create index if not exists attendance_membership_idx
  on public.attendance(membership_id, session_id) where membership_id is not null;
create unique index if not exists attendance_session_participant_unique
  on public.attendance(session_id, participant_id) where participant_id is not null;
create index if not exists attendance_intervals_attendance_time_idx
  on public.attendance_intervals(attendance_id, joined_at) where attendance_id is not null;

create table if not exists public.attendance_checkpoints (
  checkpoint_id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(attendance_id) on delete restrict,
  checkpoint_type text not null check (checkpoint_type in ('start','middle','end')),
  checkpoint_status text not null check (checkpoint_status in ('present','not_present','not_applicable')),
  notes text,
  marked_by uuid not null references auth.users(id) on delete restrict,
  marked_at timestamptz not null default now()
);
create index if not exists attendance_checkpoints_record_idx
  on public.attendance_checkpoints(attendance_id, checkpoint_type, marked_at desc);

create table if not exists public.attendance_corrections (
  correction_id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(attendance_id) on delete restrict,
  original_value jsonb not null,
  corrected_value jsonb not null,
  correction_reason text not null check (length(btrim(correction_reason)) > 0),
  corrected_by uuid not null references auth.users(id) on delete restrict,
  corrected_at timestamptz not null default now()
);
create index if not exists attendance_corrections_record_idx
  on public.attendance_corrections(attendance_id, corrected_at desc);

create table if not exists public.attendance_disputes (
  dispute_id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(attendance_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  dispute_reason text not null check (length(btrim(dispute_reason)) > 0),
  submitted_at timestamptz not null default now(),
  dispute_status text not null default 'open' check (dispute_status in ('open','in_review','resolved_approved','resolved_rejected','closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  resolution text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz
);
create index if not exists attendance_disputes_status_idx
  on public.attendance_disputes(dispute_status, submitted_at desc);

create table if not exists public.attendance_monthly_summaries (
  summary_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  calendar_month date not null check (extract(day from calendar_month) = 1),
  summary_snapshot jsonb not null,
  shared_at timestamptz,
  shared_by uuid references auth.users(id) on delete set null,
  dispute_deadline timestamptz,
  created_at timestamptz not null default now(),
  unique(participant_id, calendar_month)
);

create or replace function public.set_attendance_disposition(
  _session_id uuid,_participant_id uuid,_detail_status text,_reason text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_session public.sessions%rowtype; v_part public.participants%rowtype; v_membership uuid; v_attendance uuid; v_old public.attendance%rowtype; v_day date;
begin
  if _detail_status not in ('present','absent','late','left_early','pending_verification') then
    raise exception 'This attendance status is not currently available.' using errcode='22023';
  end if;
  select * into v_session from public.sessions where session_id=_session_id;
  if not found then raise exception 'Session not found.' using errcode='P0002'; end if;
  if not public.is_admin() and (not public.has_role('facilitator'::public.app_role) or v_session.facilitator_user_id is distinct from auth.uid()) then
    raise exception 'Only the assigned facilitator or an administrator can record this attendance.' using errcode='42501';
  end if;
  if v_session.status in ('cancelled','rescheduled') then raise exception 'Cancelled or rescheduled sessions cannot receive attendance.' using errcode='23514'; end if;
  if not exists (select 1 from public.session_participants sp where sp.session_id=_session_id and sp.participant_id=_participant_id and sp.roster_status='expected') then
    raise exception 'Participant is not on this session roster.' using errcode='42501';
  end if;
  select * into v_part from public.participants where participant_id=_participant_id;
  if not found then raise exception 'Participant not found.' using errcode='P0002'; end if;
  v_day:=(v_session.starts_at at time zone 'Asia/Kolkata')::date;
  select m.membership_id into v_membership from public.memberships m
  where m.participant_id=_participant_id and m.starts_on<=v_day and (m.ends_on is null or m.ends_on>=v_day)
    and not exists(select 1 from public.membership_pauses p where p.membership_id=m.membership_id and p.pause_start<=v_day and (p.actual_resume is null or p.actual_resume>v_day))
    and not exists(select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date<=v_day)
  order by m.starts_on desc limit 1;
  if v_membership is null then raise exception 'No membership period covers this session date.' using errcode='23514'; end if;
  select * into v_old from public.attendance where session_id=_session_id and participant_id=_participant_id for update;
  if not found and v_part.auth_user_id is not null then
    select * into v_old from public.attendance where session_id=_session_id and user_id=v_part.auth_user_id for update;
  end if;
  if not found then
    insert into public.attendance(session_id,user_id,participant_id,membership_id,attendance_detail_status,verification_status,cashback_qualification_status,status,facilitator_note,updated_by)
    values(_session_id,v_part.auth_user_id,_participant_id,v_membership,_detail_status,'pending_verification',case when _detail_status='absent' then 'does_not_qualify' else 'pending_review' end,case when _detail_status='absent' then 'absent'::public.attendance_status else 'pending'::public.attendance_status end,nullif(btrim(_reason),''),auth.uid())
    on conflict(session_id,participant_id) where participant_id is not null do update set membership_id=excluded.membership_id returning attendance_id into v_attendance;
  else
    v_attendance:=v_old.attendance_id;
    if v_old.attendance_detail_status<>_detail_status and v_old.attendance_detail_status<>'pending_verification' then
      if nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'A correction reason is required when changing an existing attendance status.' using errcode='22023'; end if;
      insert into public.attendance_corrections(attendance_id,original_value,corrected_value,correction_reason,corrected_by)
      values(v_attendance,jsonb_build_object('attendance_detail_status',v_old.attendance_detail_status,'verification_status',v_old.verification_status,'status',v_old.status::text),jsonb_build_object('attendance_detail_status',_detail_status,'verification_status','pending_verification'),btrim(_reason),auth.uid());
    end if;
    update public.attendance set participant_id=_participant_id,membership_id=v_membership,attendance_detail_status=_detail_status,
      verification_status='pending_verification',cashback_qualification_status=case when _detail_status='absent' then 'does_not_qualify' else 'pending_review' end,
      status=case when _detail_status='absent' then 'absent'::public.attendance_status else 'pending'::public.attendance_status end,
      facilitator_note=coalesce(nullif(btrim(_reason),''),facilitator_note),updated_by=auth.uid(),verified_by=null,verified_at=null
    where attendance_id=v_attendance;
  end if;
  update public.sessions set attendance_review_status='pending_verification' where session_id=_session_id and attendance_review_status<>'needs_review';
  return v_attendance;
end;
$$;
revoke all on function public.set_attendance_disposition(uuid,uuid,text,text) from public,anon;
grant execute on function public.set_attendance_disposition(uuid,uuid,text,text) to authenticated;

create or replace function public.verify_attendance_record(_attendance_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_a public.attendance%rowtype; v_s public.sessions%rowtype; v_remaining integer;
begin
  select * into v_a from public.attendance where attendance_id=_attendance_id for update;
  if not found then raise exception 'Attendance record not found.' using errcode='P0002'; end if;
  select * into v_s from public.sessions where session_id=v_a.session_id;
  if not public.is_admin() and (not public.has_role('facilitator'::public.app_role) or v_s.facilitator_user_id is distinct from auth.uid()) then
    raise exception 'Only the assigned facilitator or an administrator can verify this session.' using errcode='42501';
  end if;
  if v_a.attendance_detail_status='pending_verification' then raise exception 'Record an attendance status before verifying it.' using errcode='23514'; end if;
  if exists(select 1 from unnest(array['start','middle','end']::text[]) as required(checkpoint_type)
    where not exists(select 1 from public.attendance_checkpoints c where c.attendance_id=_attendance_id and c.checkpoint_type=required.checkpoint_type)) then
    raise exception 'Complete all three facilitator checkpoints, or record Not Applicable with a reason, before verification.' using errcode='23514';
  end if;
  update public.attendance set verification_status='verified',verified_by=auth.uid(),verified_at=now(),
    status=case when attendance_detail_status='absent' then 'absent'::public.attendance_status else 'valid'::public.attendance_status end,
    updated_by=auth.uid(),cashback_qualification_status=case when attendance_detail_status='absent' then 'does_not_qualify' else 'pending_review' end
  where attendance_id=_attendance_id;
  select count(*) into v_remaining from public.session_participants sp
  left join public.attendance a on a.session_id=sp.session_id and a.participant_id=sp.participant_id
  where sp.session_id=v_a.session_id and sp.roster_status='expected' and coalesce(a.verification_status,'not_verified')<>'verified';
  update public.sessions set attendance_review_status=case when v_remaining=0 then 'completed' else 'pending_verification' end where session_id=v_a.session_id;
  return true;
end;
$$;
revoke all on function public.verify_attendance_record(uuid) from public,anon;
grant execute on function public.verify_attendance_record(uuid) to authenticated;

create or replace function public.record_attendance_checkpoint(
  _session_id uuid,_participant_id uuid,_checkpoint_type text,_checkpoint_status text,_notes text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_session public.sessions%rowtype; v_part public.participants%rowtype; v_membership uuid; v_attendance uuid; v_day date;
begin
  if _checkpoint_type not in ('start','middle','end') or _checkpoint_status not in ('present','not_present','not_applicable') then
    raise exception 'Invalid checkpoint type or status.' using errcode='22023';
  end if;
  if _checkpoint_status='not_applicable' and nullif(btrim(coalesce(_notes,'')),'') is null then
    raise exception 'Explain why this checkpoint is not applicable.' using errcode='22023';
  end if;
  select * into v_session from public.sessions where session_id=_session_id;
  if not found then raise exception 'Session not found.' using errcode='P0002'; end if;
  if not public.is_admin() and (not public.has_role('facilitator'::public.app_role) or v_session.facilitator_user_id is distinct from auth.uid()) then
    raise exception 'Only the assigned facilitator or an administrator can mark this session.' using errcode='42501';
  end if;
  if v_session.status in ('cancelled','rescheduled') then raise exception 'Cancelled or rescheduled sessions cannot receive attendance checkpoints.' using errcode='23514'; end if;
  if not public.is_admin() and not exists (
    select 1 from public.session_participants sp where sp.session_id=_session_id and sp.participant_id=_participant_id and sp.roster_status='expected'
  ) then raise exception 'Participant is not on this session roster.' using errcode='42501'; end if;
  select * into v_part from public.participants where participant_id=_participant_id;
  if not found then raise exception 'Participant not found.' using errcode='P0002'; end if;
  v_day:=(v_session.starts_at at time zone 'Asia/Kolkata')::date;
  select m.membership_id into v_membership from public.memberships m
  where m.participant_id=_participant_id and m.starts_on<=v_day and (m.ends_on is null or m.ends_on>=v_day)
    and not exists(select 1 from public.membership_pauses p where p.membership_id=m.membership_id and p.pause_start<=v_day and (p.actual_resume is null or p.actual_resume>v_day))
    and not exists(select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date<=v_day)
  order by m.starts_on desc limit 1;
  if v_membership is null then raise exception 'No membership period covers this session date; review the participant eligibility before recording attendance.' using errcode='23514'; end if;
  select attendance_id into v_attendance from public.attendance where session_id=_session_id and participant_id=_participant_id for update;
  if v_attendance is null and v_part.auth_user_id is not null then
    select attendance_id into v_attendance from public.attendance where session_id=_session_id and user_id=v_part.auth_user_id for update;
  end if;
  if v_attendance is null then
    insert into public.attendance(session_id,user_id,participant_id,membership_id)
    values(_session_id,v_part.auth_user_id,_participant_id,v_membership)
    on conflict(session_id,participant_id) where participant_id is not null do update set membership_id=excluded.membership_id returning attendance_id into v_attendance;
  else
    update public.attendance set participant_id=_participant_id,membership_id=coalesce(v_membership,membership_id) where attendance_id=v_attendance;
  end if;
  insert into public.attendance_checkpoints(attendance_id,checkpoint_type,checkpoint_status,notes,marked_by)
  values(v_attendance,_checkpoint_type,_checkpoint_status,nullif(btrim(_notes),''),auth.uid());
  update public.attendance set
    facilitator_start_check=case when _checkpoint_type='start' then case when _checkpoint_status='not_applicable' then null else _checkpoint_status='present' end else facilitator_start_check end,
    facilitator_middle_check=case when _checkpoint_type='middle' then case when _checkpoint_status='not_applicable' then null else _checkpoint_status='present' end else facilitator_middle_check end,
    facilitator_end_check=case when _checkpoint_type='end' then case when _checkpoint_status='not_applicable' then null else _checkpoint_status='present' end else facilitator_end_check end,
    updated_by=auth.uid()
  where attendance_id=v_attendance;
  update public.sessions set attendance_review_status=case when attendance_review_status='not_started' then 'in_progress' else attendance_review_status end where session_id=_session_id;
  return v_attendance;
end;
$$;
revoke all on function public.record_attendance_checkpoint(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.record_attendance_checkpoint(uuid,uuid,text,text,text) to authenticated;

create or replace view public.attendance_interval_totals with (security_barrier=true) as
with interval_aggregate as (
  select ai.attendance_id,
    count(*)::integer as join_count,
    count(*) filter (where ai.left_at is not null)::integer as closed_interval_count,
    count(*) filter (where ai.left_at is null)::integer as unresolved_interval_count,
    min(ai.joined_at) as first_join_at,
    max(ai.left_at) filter (where ai.left_at is not null) as last_leave_at,
    range_agg(tstzrange(greatest(ai.joined_at,s.starts_at),least(ai.left_at,s.ends_at),'[)'))
      filter (where ai.left_at is not null and ai.joined_at < s.ends_at and ai.left_at > s.starts_at) as merged_intervals
  from public.attendance_intervals ai
  join public.attendance a on a.attendance_id=ai.attendance_id
  join public.sessions s on s.session_id=a.session_id
  group by ai.attendance_id
)
select a.attendance_id,a.session_id,a.participant_id,
  coalesce(i.closed_interval_count,0) as closed_interval_count,
  coalesce(i.unresolved_interval_count,0) as unresolved_interval_count,
  greatest(coalesce(i.join_count,0)-1,0) as total_rejoins,
  i.first_join_at,i.last_leave_at,
  case when coalesce(i.unresolved_interval_count,0)>0 then null
       else coalesce((select sum(extract(epoch from upper(r.merged_interval)-lower(r.merged_interval)))::integer
         from unnest(i.merged_intervals) as r(merged_interval)),0)
  end as total_meeting_seconds
from public.attendance a
left join interval_aggregate i on i.attendance_id=a.attendance_id
where public.can_access_session(a.session_id);

grant select on public.attendance_interval_totals to authenticated;

alter table public.attendance_checkpoints enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.attendance_disputes enable row level security;
alter table public.attendance_monthly_summaries enable row level security;
grant select, insert on public.attendance_checkpoints to authenticated;
grant select, insert on public.attendance_corrections to authenticated;
grant select, insert, update on public.attendance_disputes to authenticated;
grant select, insert, update on public.attendance_monthly_summaries to authenticated;

create policy sessions_attendance_staff_read on public.sessions for select to authenticated using (
  public.is_admin() or public.has_role('community_growth'::public.app_role)
  or (public.has_role('facilitator'::public.app_role) and facilitator_user_id=(select auth.uid()))
);
create policy batches_community_growth_read on public.batches for select to authenticated using (
  public.has_role('community_growth'::public.app_role)
);
create policy attendance_growth_read on public.attendance for select to authenticated using (
  public.has_role('community_growth'::public.app_role)
);

create policy attendance_checkpoints_read_scoped on public.attendance_checkpoints for select to authenticated using (
  public.is_admin() or public.has_role('community_growth'::public.app_role) or exists ( 
    select 1 from public.attendance a join public.sessions s on s.session_id = a.session_id
    where a.attendance_id = attendance_checkpoints.attendance_id and public.can_access_session(s.session_id)
  )
);
create policy attendance_checkpoints_insert_staff on public.attendance_checkpoints for insert to authenticated with check (
  public.is_admin() or exists (
    select 1 from public.attendance a join public.sessions s on s.session_id = a.session_id
    where a.attendance_id = attendance_checkpoints.attendance_id
      and public.has_role('facilitator'::public.app_role)
      and s.facilitator_user_id = (select auth.uid())
  )
);

create policy attendance_corrections_read_staff on public.attendance_corrections for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.attendance a join public.sessions s on s.session_id = a.session_id
    where a.attendance_id = attendance_corrections.attendance_id and public.can_access_session(s.session_id)
  )
);
create policy attendance_corrections_insert_admin on public.attendance_corrections for insert to authenticated with check (public.is_admin());

create policy attendance_disputes_read_scoped on public.attendance_disputes for select to authenticated using (
  public.is_admin() or public.has_role('community_growth'::public.app_role)
  or participant_id in (select p.participant_id from public.participants p where p.auth_user_id = (select auth.uid()))
);
create policy attendance_disputes_member_insert on public.attendance_disputes for insert to authenticated with check (
  participant_id in (select p.participant_id from public.participants p where p.auth_user_id = (select auth.uid()))
  and exists (select 1 from public.attendance a where a.attendance_id = attendance_disputes.attendance_id and a.participant_id = attendance_disputes.participant_id)
);
create policy attendance_disputes_staff_update on public.attendance_disputes for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy attendance_monthly_summaries_read_scoped on public.attendance_monthly_summaries for select to authenticated using (
  public.is_admin() or public.has_role('community_growth'::public.app_role)
  or participant_id in (select p.participant_id from public.participants p where p.auth_user_id = (select auth.uid()))
);
create policy attendance_monthly_summaries_admin_manage on public.attendance_monthly_summaries for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.sync_attendance_rosters_after_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_session record; v_participant uuid; v_old_batch uuid;
begin
  if tg_table_name='sessions' then
    perform public.sync_session_participant_roster(new.session_id);
  elsif tg_table_name='participant_batch_assignments' then
    if tg_op='UPDATE' then v_old_batch:=old.batch_id; else v_old_batch:=new.batch_id; end if;
    for v_session in select session_id from public.sessions where status='upcoming' and starts_at>now()
      and batch_id in (new.batch_id,v_old_batch) loop
      perform public.sync_session_participant_roster(v_session.session_id);
    end loop;
  elsif tg_table_name='memberships' or tg_table_name='participants' then
    v_participant:=coalesce(new.participant_id,old.participant_id);
    for v_session in select distinct s.session_id from public.sessions s
      join public.participant_batch_assignments a on a.batch_id=s.batch_id
      where a.participant_id=v_participant and s.status='upcoming' and s.starts_at>now() loop
      perform public.sync_session_participant_roster(v_session.session_id);
    end loop;
  end if;
  return new;
end;
$$;
create trigger sessions_attendance_roster_sync after insert or update of batch_id,starts_at,ends_at,status on public.sessions
for each row execute function public.sync_attendance_rosters_after_change();
create trigger assignments_attendance_roster_sync after insert or update on public.participant_batch_assignments
for each row execute function public.sync_attendance_rosters_after_change();
create trigger memberships_attendance_roster_sync after insert or update of participant_id,status,starts_on,ends_on on public.memberships
for each row execute function public.sync_attendance_rosters_after_change();
create trigger participants_attendance_roster_sync after update of registration_status,administrative_status,flexible_arrangement_approved on public.participants
for each row execute function public.sync_attendance_rosters_after_change();

create trigger attendance_checkpoints_audit after insert on public.attendance_checkpoints
for each row execute function public.audit_sensitive_row('checkpoint_id');
create trigger attendance_corrections_audit after insert on public.attendance_corrections
for each row execute function public.audit_sensitive_row('correction_id');
create trigger attendance_disputes_audit after insert or update on public.attendance_disputes
for each row execute function public.audit_sensitive_row('dispute_id');
