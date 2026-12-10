-- Roles, onboarding and row-level access policies for UMR.
-- Admin/finance membership is never self-assignable from an authenticated browser session.

create or replace function public.handle_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (user_id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'member')
  on conflict (user_id, role) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_auth_user_created();

create or replace function public.handle_auth_user_email_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where user_id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_auth_user_email_updated();

create or replace function public.has_role(_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = _role
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.has_role('admin'::public.app_role); $$;

create or replace function public.is_finance_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select public.has_role('admin'::public.app_role) or public.has_role('finance'::public.app_role); $$;

create or replace function public.is_facilitator_for_batch(_batch_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('admin'::public.app_role) or exists (
    select 1 from public.batches b
    where b.batch_id = _batch_id and b.facilitator_user_id = (select auth.uid())
  );
$$;

create or replace function public.is_current_user_in_batch(_batch_id uuid, _at timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.batch_members bm
    where bm.batch_id = _batch_id
      and bm.user_id = (select auth.uid())
      and bm.starts_on <= (_at at time zone 'Asia/Kolkata')::date
      and (bm.ends_on is null or bm.ends_on >= (_at at time zone 'Asia/Kolkata')::date)
  );
$$;

create or replace function public.is_assigned_facilitator_for_user(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_role('facilitator'::public.app_role) and exists (
    select 1 from public.batches b
    join public.batch_members bm on bm.batch_id = b.batch_id
    where b.facilitator_user_id = (select auth.uid())
      and bm.user_id = _user_id
      and bm.starts_on <= current_date
      and (bm.ends_on is null or bm.ends_on >= current_date)
  );
$$;

create or replace function public.can_access_session(_session_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.sessions s
    where s.session_id = _session_id
      and (
        public.is_admin()
        or (public.has_role('facilitator'::public.app_role) and s.facilitator_user_id = (select auth.uid()))
        or public.is_current_user_in_batch(s.batch_id, s.starts_at)
      )
  );
$$;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.packages enable row level security;
alter table public.subscriptions enable row level security;
alter table public.batches enable row level security;
alter table public.batch_members enable row level security;
alter table public.sessions enable row level security;
alter table public.zoom_meetings enable row level security;
alter table public.zoom_identity_mappings enable row level security;
alter table public.zoom_webhook_events enable row level security;
alter table public.attendance_intervals enable row level security;
alter table public.video_state_events enable row level security;
alter table public.attendance enable row level security;
alter table public.cashback_policy_versions enable row level security;
alter table public.cashback_runs enable row level security;
alter table public.cashback_items enable row level security;
alter table public.cashback_payouts enable row level security;
alter table public.payment_records enable row level security;
alter table public.referrals enable row level security;
alter table public.announcements enable row level security;
alter table public.community_events enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- Read access is granted deliberately per table. RLS remains the row-level boundary.
grant usage on schema public to anon, authenticated;
grant select on public.packages to anon, authenticated;
grant select on public.profiles, public.user_roles, public.subscriptions, public.batches,
  public.batch_members, public.sessions, public.zoom_meetings, public.zoom_identity_mappings,
  public.attendance_intervals, public.video_state_events, public.attendance,
  public.cashback_policy_versions, public.cashback_runs, public.cashback_items,
  public.cashback_payouts, public.payment_records, public.referrals,
  public.announcements, public.community_events, public.notifications, public.audit_logs
  to authenticated;

grant update (full_name, phone, avatar_url, instrument_or_style, experience_level, practice_goals)
  on public.profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;
-- Writes requiring trusted role checks, provider secrets, or financial approvals are handled by backend functions.
grant insert, update on public.batches, public.batch_members, public.sessions, public.attendance,
  public.announcements, public.community_events to authenticated;
grant insert, update on public.packages to authenticated;
grant insert, update on public.cashback_policy_versions to authenticated;
grant insert, update on public.payment_records to authenticated;

-- Profiles: own record, or the assigned facilitator's active participants, or admin.
create policy profiles_read_scoped on public.profiles for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin() or public.is_assigned_facilitator_for_user(user_id));
create policy profiles_update_self on public.profiles for update to authenticated
using (user_id = (select auth.uid()) or public.is_admin())
with check (user_id = (select auth.uid()) or public.is_admin());

create policy roles_read_self_or_admin on public.user_roles for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin());

create policy packages_read_catalogue on public.packages for select to anon, authenticated using (active);
create policy packages_admin_manage on public.packages for all to authenticated
using (public.is_admin()) with check (public.is_admin());

create policy subscriptions_read_own_or_finance on public.subscriptions for select to authenticated
using (user_id = (select auth.uid()) or public.is_finance_or_admin());

create policy batches_read_assigned on public.batches for select to authenticated
using (public.is_admin() or facilitator_user_id = (select auth.uid()) or public.is_current_user_in_batch(batch_id));
create policy batches_admin_manage on public.batches for insert to authenticated with check (public.is_admin());
create policy batches_admin_update on public.batches for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy batch_members_read_scoped on public.batch_members for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin() or public.is_facilitator_for_batch(batch_id));
create policy batch_members_admin_insert on public.batch_members for insert to authenticated with check (public.is_admin());
create policy batch_members_admin_update on public.batch_members for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy sessions_read_assigned on public.sessions for select to authenticated
using (public.can_access_session(session_id));
create policy sessions_admin_insert on public.sessions for insert to authenticated with check (public.is_admin());
create policy sessions_admin_update on public.sessions for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy zoom_meetings_read_assigned on public.zoom_meetings for select to authenticated
using (exists (select 1 from public.sessions s where s.session_id = zoom_meetings.session_id and public.can_access_session(s.session_id)));
-- Zoom identity mapping and raw webhook data are never exposed to browser clients.
create policy zoom_identity_admin_read on public.zoom_identity_mappings for select to authenticated using (public.is_admin());

create policy intervals_read_own_or_assigned_staff on public.attendance_intervals for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = attendance_intervals.session_id and public.can_access_session(s.session_id)
));
create policy video_events_read_own_or_assigned_staff on public.video_state_events for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = video_state_events.session_id and public.can_access_session(s.session_id)
));

create policy attendance_read_own_or_assigned_staff on public.attendance for select to authenticated
using (user_id = (select auth.uid()) or public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = attendance.session_id and public.can_access_session(s.session_id)
));
create policy attendance_facilitator_insert on public.attendance for insert to authenticated
with check (public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = attendance.session_id
    and public.has_role('facilitator'::public.app_role)
    and s.facilitator_user_id = (select auth.uid())
));
create policy attendance_facilitator_update on public.attendance for update to authenticated
using (public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = attendance.session_id
    and public.has_role('facilitator'::public.app_role)
    and s.facilitator_user_id = (select auth.uid())
))
with check (public.is_admin() or exists (
  select 1 from public.sessions s where s.session_id = attendance.session_id
    and public.has_role('facilitator'::public.app_role)
    and s.facilitator_user_id = (select auth.uid())
));

create policy cashback_policy_read_published_or_finance on public.cashback_policy_versions for select to authenticated
using (published or public.is_finance_or_admin());
create policy cashback_policy_admin_insert on public.cashback_policy_versions for insert to authenticated with check (public.is_admin());
create policy cashback_policy_admin_update on public.cashback_policy_versions for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy cashback_runs_read_own_or_finance on public.cashback_runs for select to authenticated
using (public.is_finance_or_admin() or exists (
  select 1 from public.cashback_items ci where ci.cashback_run_id = cashback_runs.cashback_run_id and ci.user_id = (select auth.uid())
));
create policy cashback_items_read_own_or_finance on public.cashback_items for select to authenticated
using (user_id = (select auth.uid()) or public.is_finance_or_admin());
create policy cashback_payouts_read_own_or_finance on public.cashback_payouts for select to authenticated
using (public.is_finance_or_admin() or exists (
  select 1 from public.cashback_items ci where ci.cashback_item_id = cashback_payouts.cashback_item_id and ci.user_id = (select auth.uid())
));

create policy payment_records_read_own_or_finance on public.payment_records for select to authenticated
using (user_id = (select auth.uid()) or public.is_finance_or_admin());
create policy payment_records_finance_insert on public.payment_records for insert to authenticated with check (public.is_finance_or_admin());
create policy payment_records_finance_update on public.payment_records for update to authenticated using (public.is_finance_or_admin()) with check (public.is_finance_or_admin());

create policy referrals_read_involved_or_finance on public.referrals for select to authenticated
using (referrer_user_id = (select auth.uid()) or referred_user_id = (select auth.uid()) or public.is_finance_or_admin());

create policy announcements_read_published_or_admin on public.announcements for select to authenticated
using ((published and (batch_id is null or public.is_current_user_in_batch(batch_id))) or public.is_admin());
create policy announcements_admin_insert on public.announcements for insert to authenticated with check (public.is_admin());
create policy announcements_admin_update on public.announcements for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy community_events_read_published_or_admin on public.community_events for select to authenticated
using (published or public.is_admin());
create policy community_events_admin_insert on public.community_events for insert to authenticated with check (public.is_admin());
create policy community_events_admin_update on public.community_events for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy notifications_read_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_mark_read_own on public.notifications for update to authenticated
using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());

-- Raw webhook rows, cashback writes/approvals, payout writes, and audit inserts intentionally
-- have no authenticated-browser policies. Supabase service-role Edge Functions will own them.
revoke all on public.zoom_webhook_events, public.cashback_runs, public.cashback_items,
  public.cashback_payouts, public.audit_logs from anon, authenticated;
grant select on public.cashback_runs, public.cashback_items, public.cashback_payouts, public.audit_logs to authenticated;
revoke insert, update, delete on public.attendance_intervals, public.video_state_events,
  public.zoom_meetings, public.zoom_identity_mappings from anon, authenticated;

-- Policy helpers are callable by RLS policies for authenticated users only.
revoke all on function public.has_role(public.app_role) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_finance_or_admin() from public, anon;
revoke all on function public.is_facilitator_for_batch(uuid) from public, anon;
revoke all on function public.is_current_user_in_batch(uuid, timestamptz) from public, anon;
revoke all on function public.is_assigned_facilitator_for_user(uuid) from public, anon;
revoke all on function public.can_access_session(uuid) from public, anon;
grant execute on function public.has_role(public.app_role), public.is_admin(), public.is_finance_or_admin(),
  public.is_facilitator_for_batch(uuid), public.is_current_user_in_batch(uuid, timestamptz),
  public.is_assigned_facilitator_for_user(uuid), public.can_access_session(uuid) to authenticated;
