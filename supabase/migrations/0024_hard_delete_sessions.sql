-- Admin-only permanent deletion of a session and all records that exist solely
-- because of it. Financial parent items/payouts and participant records remain;
-- session-specific cashback calculation lines are removed with the session.
-- The legacy protective/audit triggers must not block or recreate history for
-- a deletion that explicitly removes that history.
drop trigger if exists sessions_preserve_history on public.sessions;
drop trigger if exists sessions_activity_audit on public.sessions;

create or replace function public.delete_session_and_related_records(_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attendance_ids uuid[];
  v_dispute_ids uuid[];
  v_zoom_ids text[];
begin
  if not public.is_admin() then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;
  if not exists(select 1 from public.sessions where session_id=_session_id) then
    return false;
  end if;

  select coalesce(array_agg(attendance_id),array[]::uuid[]) into v_attendance_ids
  from public.attendance where session_id=_session_id;
  select coalesce(array_agg(dispute_id),array[]::uuid[]) into v_dispute_ids
  from public.attendance_disputes where attendance_id=any(v_attendance_ids);
  select coalesce(array_agg(provider_meeting_id),array[]::text[]) into v_zoom_ids
  from public.zoom_meetings where session_id=_session_id and provider_meeting_id is not null;

  -- Remove notifications and related session activity.
  delete from public.notifications n where n.notification_id in (
    select notification_id from public.session_notification_events
    where session_id=_session_id and notification_id is not null
  );
  delete from public.session_notification_events where session_id=_session_id;
  delete from public.session_activity_logs where session_id=_session_id;
  delete from public.session_notes where session_id=_session_id;

  -- Remove session-specific cashback calculations and disputes before attendance.
  delete from public.cashback_disputes where attendance_dispute_id=any(v_dispute_ids);
  delete from public.cashback_calculation_items
  where session_id=_session_id or attendance_id=any(v_attendance_ids);

  -- Remove attendance children before their parent attendance rows.
  delete from public.attendance_evidence_reviews where attendance_id=any(v_attendance_ids);
  delete from public.attendance_checkpoints where attendance_id=any(v_attendance_ids);
  delete from public.attendance_corrections where attendance_id=any(v_attendance_ids);
  delete from public.attendance_disputes where attendance_id=any(v_attendance_ids);
  delete from public.attendance_intervals where session_id=_session_id or attendance_id=any(v_attendance_ids);
  delete from public.video_state_events where session_id=_session_id;
  delete from public.attendance where attendance_id=any(v_attendance_ids);

  -- Remove rosters, meeting links, legacy Zoom records, and their raw webhooks.
  delete from public.session_participants where session_id=_session_id;
  delete from public.participant_session_meetings where session_id=_session_id;
  delete from public.session_meetings where session_id=_session_id;
  delete from public.zoom_webhook_events where provider_meeting_id=any(v_zoom_ids);
  delete from public.zoom_meetings where session_id=_session_id;

  -- Purge generic audit entries for this session and its dependent records.
  delete from public.audit_logs al where
    (al.table_name='sessions' and al.record_id=_session_id)
    or al.before_data->>'session_id'=_session_id::text
    or al.after_data->>'session_id'=_session_id::text
    or al.before_data->>'attendance_id'=any(v_attendance_ids::text[])
    or al.after_data->>'attendance_id'=any(v_attendance_ids::text[])
    or al.before_data->>'attendance_dispute_id'=any(v_dispute_ids::text[])
    or al.after_data->>'attendance_dispute_id'=any(v_dispute_ids::text[])
    or al.record_id=any(v_attendance_ids)
    or al.record_id=any(v_dispute_ids);

  delete from public.sessions where session_id=_session_id;
  return true;
end;
$$;
revoke all on function public.delete_session_and_related_records(uuid) from public,anon;
grant execute on function public.delete_session_and_related_records(uuid) to authenticated;
