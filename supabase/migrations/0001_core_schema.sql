-- Udukku Music Room core schema.
-- Local migration only: has not been applied to any Supabase project.
-- No participant/demo rows are seeded. The confirmed UMR package catalogue is seeded below.

create extension if not exists pgcrypto with schema extensions;

do $$ begin
  create type public.app_role as enum ('member', 'facilitator', 'admin', 'finance');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.session_status as enum ('upcoming', 'live', 'completed', 'cancelled', 'rescheduled');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.attendance_status as enum ('pending', 'valid', 'invalid', 'absent', 'disputed');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.cashback_run_status as enum ('draft', 'calculated', 'under_verification', 'approved', 'rejected', 'paid');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.subscription_status as enum ('active', 'paused', 'cancelled', 'expired');
exception when duplicate_object then null;
end $$;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  email text unique,
  full_name text not null default '',
  phone text,
  avatar_url text,
  instrument_or_style text,
  experience_level text,
  practice_goals text,
  profile_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete restrict,
  role public.app_role not null,
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table if not exists public.packages (
  package_id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  monthly_fee_paise integer not null check (monthly_fee_paise >= 0),
  sessions_per_week smallint,
  target_sessions_per_month smallint,
  flexible_schedule boolean not null default false,
  community_events_included boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (sessions_per_week is null or sessions_per_week > 0),
  check (target_sessions_per_month is null or target_sessions_per_month > 0)
);

-- Rates and package structure are copied from the supplied UMR brochure.
insert into public.packages (code, name, monthly_fee_paise, sessions_per_week, target_sessions_per_month, flexible_schedule, community_events_included)
values
  ('casual', 'Casual', 0, null, null, true, false),
  ('habit_8_day', 'Habit 8-Day', 79900, 2, 8, false, true),
  ('habit_12_day', 'Habit 12-Day', 99900, 3, 12, false, true),
  ('habit_24_day', 'Habit 24-Day', 189900, 6, 24, false, true)
on conflict (code) do nothing;

create table if not exists public.subscriptions (
  subscription_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  package_id uuid not null references public.packages(package_id) on delete restrict,
  status public.subscription_status not null default 'active',
  starts_on date not null,
  renews_on date,
  ends_on date,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists subscriptions_user_status_idx on public.subscriptions (user_id, status);
create index if not exists subscriptions_renewal_idx on public.subscriptions (renews_on) where status = 'active';

create table if not exists public.batches (
  batch_id uuid primary key default gen_random_uuid(),
  name text not null,
  facilitator_user_id uuid references public.profiles(user_id) on delete set null,
  timezone text not null default 'Asia/Kolkata',
  recurring_days smallint[] not null default '{}',
  starts_at_local time,
  ends_at_local time,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(recurring_days) <= 7),
  check (starts_at_local is null or ends_at_local is null or ends_at_local > starts_at_local)
);
create index if not exists batches_facilitator_idx on public.batches (facilitator_user_id) where active;

create table if not exists public.batch_members (
  batch_member_id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(batch_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  starts_on date not null default current_date,
  ends_on date,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on),
  unique (batch_id, user_id, starts_on)
);
create index if not exists batch_members_user_idx on public.batch_members (user_id, batch_id);
create index if not exists batch_members_batch_idx on public.batch_members (batch_id, user_id);

create table if not exists public.sessions (
  session_id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.batches(batch_id) on delete restrict,
  facilitator_user_id uuid references public.profiles(user_id) on delete set null,
  title text not null default 'Music Room practice',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status public.session_status not null default 'upcoming',
  cancellation_or_change_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists sessions_batch_start_idx on public.sessions (batch_id, starts_at desc);
create index if not exists sessions_status_start_idx on public.sessions (status, starts_at);

create table if not exists public.zoom_meetings (
  zoom_meeting_id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions(session_id) on delete restrict,
  provider_meeting_id text unique,
  join_url text,
  host_user_id uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.zoom_identity_mappings (
  mapping_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  provider_identity text not null unique,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (mapping_id, user_id)
);
create index if not exists zoom_identity_user_idx on public.zoom_identity_mappings (user_id);

create table if not exists public.zoom_webhook_events (
  webhook_event_id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  provider_meeting_id text,
  provider_participant_id text,
  event_type text not null,
  occurred_at timestamptz,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);
create index if not exists zoom_webhook_meeting_time_idx on public.zoom_webhook_events (provider_meeting_id, occurred_at);

create table if not exists public.attendance_intervals (
  interval_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  joined_at timestamptz not null,
  left_at timestamptz,
  source text not null check (source in ('zoom_webhook', 'zoom_report', 'manual')),
  verified boolean not null default false,
  source_event_id text unique,
  created_at timestamptz not null default now(),
  check (left_at is null or left_at >= joined_at)
);
create index if not exists attendance_intervals_session_user_idx on public.attendance_intervals (session_id, user_id, joined_at);
create index if not exists attendance_intervals_user_joined_idx on public.attendance_intervals (user_id, joined_at desc);

create table if not exists public.video_state_events (
  video_event_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  video_on boolean not null,
  occurred_at timestamptz not null,
  source text not null check (source in ('meeting_sdk', 'manual')),
  verified boolean not null default false,
  source_event_id text unique,
  created_at timestamptz not null default now()
);
create index if not exists video_state_user_time_idx on public.video_state_events (session_id, user_id, occurred_at);

create table if not exists public.attendance (
  attendance_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  status public.attendance_status not null default 'pending',
  presence_seconds integer check (presence_seconds is null or presence_seconds >= 0),
  verified_video_seconds integer check (verified_video_seconds is null or verified_video_seconds >= 0),
  facilitator_start_check boolean,
  facilitator_middle_check boolean,
  facilitator_end_check boolean,
  facilitator_note text,
  correction_reason text,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, user_id)
);
create index if not exists attendance_user_session_idx on public.attendance (user_id, session_id);
create index if not exists attendance_status_idx on public.attendance (status, session_id);

create table if not exists public.cashback_policy_versions (
  policy_version_id uuid primary key default gen_random_uuid(),
  version_name text not null unique,
  source_document text not null default 'UMR Brochure',
  effective_from date,
  effective_to date,
  rules jsonb not null,
  published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_from is null or effective_to >= effective_from)
);

create table if not exists public.cashback_runs (
  cashback_run_id uuid primary key default gen_random_uuid(),
  calendar_month date not null check (extract(day from calendar_month) = 1),
  policy_version_id uuid references public.cashback_policy_versions(policy_version_id) on delete restrict,
  status public.cashback_run_status not null default 'draft',
  calculated_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  calculated_at timestamptz,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (calendar_month, policy_version_id),
  check (approved_by is null or calculated_by is null or approved_by <> calculated_by)
);

create table if not exists public.cashback_items (
  cashback_item_id uuid primary key default gen_random_uuid(),
  cashback_run_id uuid not null references public.cashback_runs(cashback_run_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  package_code text not null references public.packages(code) on delete restrict,
  valid_attendance_count smallint not null check (valid_attendance_count >= 0),
  refund_percentage smallint check (refund_percentage is null or refund_percentage in (0, 50, 90)),
  refund_amount_paise integer check (refund_amount_paise is null or refund_amount_paise >= 0),
  review_required boolean not null default false,
  review_reason text,
  created_at timestamptz not null default now(),
  unique (cashback_run_id, user_id)
);
create index if not exists cashback_items_user_run_idx on public.cashback_items (user_id, cashback_run_id desc);

create table if not exists public.cashback_payouts (
  cashback_payout_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid not null unique references public.cashback_items(cashback_item_id) on delete restrict,
  status text not null check (status in ('pending', 'approved', 'rejected', 'disputed', 'paid')),
  amount_paise integer not null check (amount_paise >= 0),
  rejection_reason text,
  payment_date date,
  transaction_reference text,
  processed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payment_records (
  payment_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  subscription_id uuid references public.subscriptions(subscription_id) on delete restrict,
  amount_paise integer not null check (amount_paise >= 0),
  currency text not null default 'INR' check (currency = 'INR'),
  payment_date date,
  payment_method text,
  transaction_reference text,
  status text not null check (status in ('pending', 'received', 'refunded', 'failed')),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payment_records_user_date_idx on public.payment_records (user_id, payment_date desc);

create table if not exists public.referrals (
  referral_id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles(user_id) on delete restrict,
  referred_user_id uuid references public.profiles(user_id) on delete restrict,
  referral_code text not null unique,
  status text not null check (status in ('pending', 'qualified', 'approved', 'rejected', 'rewarded')) default 'pending',
  reward_status text,
  approved_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (referred_user_id is null or referred_user_id <> referrer_user_id)
);
create index if not exists referrals_referrer_status_idx on public.referrals (referrer_user_id, status);

create table if not exists public.announcements (
  announcement_id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  batch_id uuid references public.batches(batch_id) on delete restrict,
  published boolean not null default false,
  publish_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists announcements_published_idx on public.announcements (publish_at desc) where published;

create table if not exists public.community_events (
  event_id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null,
  starts_at timestamptz not null,
  ends_at timestamptz,
  registration_url text,
  published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists community_events_published_start_idx on public.community_events (starts_at) where published;

create table if not exists public.notifications (
  notification_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  title text not null,
  body text not null,
  category text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_unread_idx on public.notifications (user_id, created_at desc) where read_at is null;

create table if not exists public.audit_logs (
  audit_log_id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  table_name text not null,
  record_id uuid,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_record_idx on public.audit_logs (table_name, record_id, created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.guard_cashback_policy_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.published then
    raise exception 'Published cashback policy versions are immutable; create a new version.';
  end if;
  if new.published and new.effective_from is null then
    raise exception 'A published cashback policy version must have an effective date.';
  end if;
  return new;
end;
$$;

create or replace function public.audit_sensitive_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;
  if tg_op = 'DELETE' then v_id := (v_old ->> tg_argv[0])::uuid;
  else v_id := (v_new ->> tg_argv[0])::uuid;
  end if;
  insert into public.audit_logs(actor_user_id, action, table_name, record_id, before_data, after_data, reason)
  values (auth.uid(), lower(tg_op), tg_table_name, v_id, v_old, v_new,
    case when v_new ? 'correction_reason' then v_new ->> 'correction_reason' else null end);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger subscriptions_updated_at before update on public.subscriptions for each row execute function public.set_updated_at();
create trigger batches_updated_at before update on public.batches for each row execute function public.set_updated_at();
create trigger sessions_updated_at before update on public.sessions for each row execute function public.set_updated_at();
create trigger zoom_meetings_updated_at before update on public.zoom_meetings for each row execute function public.set_updated_at();
create trigger attendance_updated_at before update on public.attendance for each row execute function public.set_updated_at();
create trigger cashback_payouts_updated_at before update on public.cashback_payouts for each row execute function public.set_updated_at();
create trigger referrals_updated_at before update on public.referrals for each row execute function public.set_updated_at();
create trigger announcements_updated_at before update on public.announcements for each row execute function public.set_updated_at();
create trigger community_events_updated_at before update on public.community_events for each row execute function public.set_updated_at();

create trigger attendance_audit after insert or update or delete on public.attendance
for each row execute function public.audit_sensitive_row('attendance_id');
create trigger payment_records_audit after insert or update or delete on public.payment_records
for each row execute function public.audit_sensitive_row('payment_id');
create trigger cashback_runs_audit after insert or update or delete on public.cashback_runs
for each row execute function public.audit_sensitive_row('cashback_run_id');
create trigger cashback_items_audit after insert or update or delete on public.cashback_items
for each row execute function public.audit_sensitive_row('cashback_item_id');
create trigger cashback_payouts_audit after insert or update or delete on public.cashback_payouts
for each row execute function public.audit_sensitive_row('cashback_payout_id');
create trigger cashback_policy_guard before insert or update on public.cashback_policy_versions
for each row execute function public.guard_cashback_policy_version();
create trigger cashback_policy_audit after insert or update or delete on public.cashback_policy_versions
for each row execute function public.audit_sensitive_row('policy_version_id');
