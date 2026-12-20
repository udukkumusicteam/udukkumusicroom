-- Additive session operations metadata and immutable activity history.
-- Let members read only their own snapshotted session occurrences and those occurrences' shared link.
create policy sessions_read_expected_participant on public.sessions for select to authenticated using (
  exists(select 1 from public.session_participants sp join public.participants p on p.participant_id=sp.participant_id
    where sp.session_id=sessions.session_id and p.auth_user_id=(select auth.uid()) and sp.roster_status in ('expected','completed'))
);
create policy session_meetings_read_expected_participant on public.session_meetings for select to authenticated using (
  exists(select 1 from public.session_participants sp join public.participants p on p.participant_id=sp.participant_id
    where sp.session_id=session_meetings.session_id and p.auth_user_id=(select auth.uid()) and sp.roster_status in ('expected','completed'))
);
-- Existing sessions, batch schedules, meeting links, and Attendance remain the sources of truth.
alter table public.sessions
  add column if not exists session_type text not null default 'regular_practice'
    check (session_type in ('regular_practice','special_practice','community_practice')),
  add column if not exists backup_facilitator_user_id uuid references public.profiles(user_id) on delete set null;

create table if not exists public.session_activity_logs (
  activity_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  action text not null,
  performed_by uuid references auth.users(id) on delete set null,
  previous_value jsonb,
  new_value jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists session_activity_session_time_idx on public.session_activity_logs(session_id, created_at desc);

create table if not exists public.session_notes (
  note_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  note text not null check (length(btrim(note)) > 0),
  note_type text not null default 'internal' check (note_type in ('internal','follow_up','technical')),
  author_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists session_notes_session_time_idx on public.session_notes(session_id,created_at desc);
alter table public.session_notes enable row level security;
revoke all on public.session_notes from anon,authenticated;
grant select,insert on public.session_notes to authenticated;
create policy session_notes_read_scoped on public.session_notes for select to authenticated using (public.is_admin() or exists(select 1 from public.sessions s where s.session_id=session_notes.session_id and public.can_access_session(s.session_id)));
create policy session_notes_insert_scoped on public.session_notes for insert to authenticated with check (author_id=auth.uid() and (public.is_admin() or exists(select 1 from public.sessions s where s.session_id=session_notes.session_id and public.can_access_session(s.session_id))));

create table if not exists public.session_notification_events (
  event_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  event_type text not null check (event_type in ('scheduled','rescheduled','cancelled')),
  notification_id uuid references public.notifications(notification_id) on delete set null,
  delivery_status text not null default 'in_app' check (delivery_status in ('in_app','pending_contact','failed')),
  created_at timestamptz not null default now(),
  unique(session_id,participant_id,event_type)
);
alter table public.session_notification_events enable row level security;
revoke all on public.session_notification_events from anon,authenticated;
grant select on public.session_notification_events to authenticated;
create policy session_notification_events_read_admin on public.session_notification_events for select to authenticated using (public.is_admin());

create or replace function public.notify_session_participants(_session_id uuid,_event_type text,_title text,_body text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_sp record; v_notification_id uuid; v_count integer:=0;
begin
  if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501'; end if;
  if _event_type not in ('scheduled','rescheduled','cancelled') then raise exception 'Unsupported session notification event.'; end if;
  for v_sp in select sp.participant_id,p.auth_user_id from public.session_participants sp join public.participants p on p.participant_id=sp.participant_id where sp.session_id=_session_id and sp.roster_status='expected' and p.auth_user_id is not null loop
    insert into public.session_notification_events(session_id,participant_id,event_type,delivery_status)
      values(_session_id,v_sp.participant_id,_event_type,case when v_sp.auth_user_id is null then 'pending_contact' else 'in_app' end)
      on conflict(session_id,participant_id,event_type) do nothing returning event_id into v_notification_id;
    if v_notification_id is not null then
      insert into public.notifications(user_id,title,body,category) values(v_sp.auth_user_id,_title,_body,'session') returning notification_id into v_notification_id;
      update public.session_notification_events set notification_id=v_notification_id where session_id=_session_id and participant_id=v_sp.participant_id and event_type=_event_type;
      v_count:=v_count+1;
    end if;
    v_notification_id:=null;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.notify_session_participants(uuid,text,text,text) from public,anon;
grant execute on function public.notify_session_participants(uuid,text,text,text) to authenticated;
alter table public.session_activity_logs enable row level security;
revoke all on public.session_activity_logs from anon, authenticated;
grant select on public.session_activity_logs to authenticated;
create policy session_activity_read_admin_facilitator on public.session_activity_logs for select to authenticated
  using (public.is_admin() or exists (select 1 from public.sessions s where s.session_id=session_activity_logs.session_id and public.can_access_session(s.session_id)));

create or replace function public.audit_session_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_session_id uuid; v_old jsonb; v_new jsonb; v_action text;
begin
  if tg_op='DELETE' then v_session_id:=old.session_id; v_old:=to_jsonb(old); v_action:='session_deleted';
  elsif tg_op='INSERT' then v_session_id:=new.session_id; v_new:=to_jsonb(new); v_action:='session_created';
  else v_session_id:=new.session_id; v_old:=to_jsonb(old); v_new:=to_jsonb(new); v_action:='session_updated'; end if;
  insert into public.session_activity_logs(session_id,action,performed_by,previous_value,new_value)
  values(v_session_id,v_action,auth.uid(),v_old,v_new);
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.prevent_session_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Sessions are historical records and cannot be deleted. Cancel the session instead.' using errcode='23514';
end;
$$;
create trigger sessions_preserve_history before delete on public.sessions for each row execute function public.prevent_session_delete();
revoke all on function public.audit_session_activity() from public,anon,authenticated;
drop trigger if exists sessions_activity_audit on public.sessions;
create trigger sessions_activity_audit after insert or update or delete on public.sessions for each row execute function public.audit_session_activity();
comment on table public.session_activity_logs is 'Append-only session lifecycle audit events; session rows are never hard-deleted by the team console.';

create or replace function public.link_session_intervals_to_attendance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    update public.attendance_intervals set attendance_id=new.attendance_id
    where session_id=new.session_id and user_id=new.user_id and attendance_id is null;
  end if;
  return new;
end;
$$;
revoke all on function public.link_session_intervals_to_attendance() from public,anon,authenticated;
create trigger attendance_link_meeting_intervals after insert or update of user_id,session_id on public.attendance
for each row execute function public.link_session_intervals_to_attendance();
