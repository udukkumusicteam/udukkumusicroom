-- Canonical participant records, lifecycle history, and separated invoice/payment/refund records.
-- Additive migration: legacy user_id columns and existing financial/attendance history are retained.

create sequence if not exists public.participant_code_seq start with 1 increment by 1;

create table if not exists public.participants (
  participant_id uuid primary key default gen_random_uuid(),
  participant_code text not null unique,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  full_name text not null default '',
  email text,
  phone text,
  whatsapp_number text,
  city text,
  registration_date date not null default current_date,
  registration_status text not null default 'lead' check (registration_status in ('lead','onboarding','active','archived')),
  administrative_status text not null default 'active' check (administrative_status in ('active','inactive')),
  instrument_or_style text,
  experience_level text,
  musical_goals text,
  returning_after_break boolean,
  practice_requirements text,
  enquiry_details text,
  registration_source text,
  onboarding_completed_at timestamptz,
  flexible_arrangement_approved boolean not null default false,
  flexible_arrangement_reason text,
  active_exception_reason text,
  active_exception_approved_by uuid references auth.users(id) on delete set null,
  active_exception_approved_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (active_exception_approved_at is null or active_exception_approved_by is not null)
);

create table if not exists public.participant_private_details (
  participant_id uuid primary key references public.participants(participant_id) on delete restrict,
  date_of_birth date,
  guardian_name text,
  guardian_contact text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger participant_private_details_updated_at before update on public.participant_private_details
for each row execute function public.set_updated_at();

-- Payout destination data is stored as ciphertext only; encryption/decryption keys remain server-side.
create table if not exists public.participant_payout_destinations (
  participant_id uuid primary key references public.participants(participant_id) on delete restrict,
  ciphertext bytea not null,
  key_version text not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger participant_payout_destinations_updated_at before update on public.participant_payout_destinations
for each row execute function public.set_updated_at();

create or replace function public.assign_participant_code()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.participant_code is null or btrim(new.participant_code) = '' then
    new.participant_code := 'UMR-' || lpad(nextval('public.participant_code_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;
create trigger participants_assign_code before insert on public.participants
for each row execute function public.assign_participant_code();
create trigger participants_updated_at before update on public.participants
for each row execute function public.set_updated_at();

-- Backfill exactly one canonical record for each existing member profile. Keep team profiles as-is.
insert into public.participants (auth_user_id, full_name, email, phone, instrument_or_style, experience_level, musical_goals, registration_status, onboarding_completed_at, created_at, updated_at)
select p.user_id, p.full_name, p.email, p.phone, p.instrument_or_style, p.experience_level, p.practice_goals,
       'onboarding', null, p.created_at, p.updated_at
from public.profiles p
where exists (select 1 from public.user_roles ur where ur.user_id=p.user_id and ur.role::text='member')
   or exists (select 1 from public.subscriptions s where s.user_id=p.user_id)
   or exists (select 1 from public.batch_members bm where bm.user_id=p.user_id)
   or exists (select 1 from public.attendance a where a.user_id=p.user_id)
   or exists (select 1 from public.payment_records pr where pr.user_id=p.user_id)
on conflict (auth_user_id) do nothing;

alter table public.profiles add column if not exists participant_id uuid references public.participants(participant_id) on delete restrict;
update public.profiles p set participant_id = c.participant_id
from public.participants c where c.auth_user_id = p.user_id and p.participant_id is null;
create unique index if not exists profiles_participant_id_unique on public.profiles(participant_id) where participant_id is not null;

-- Add participant_id alongside legacy auth user IDs so deployed code can migrate safely.
do $$
declare t text; c text;
begin
  foreach t in array array['subscriptions','batch_members','attendance','attendance_intervals','video_state_events','cashback_items','payment_records','notifications','member_meeting_links','participant_session_meetings'] loop
    execute format('alter table public.%I add column if not exists participant_id uuid references public.participants(participant_id) on delete restrict', t);
    execute format('update public.%I r set participant_id = p.participant_id from public.profiles p where r.user_id = p.user_id and r.participant_id is null', t);
    execute format('create index if not exists %I on public.%I(participant_id)', t || '_participant_id_idx', t);
  end loop;
  alter table public.referrals add column if not exists referrer_participant_id uuid references public.participants(participant_id) on delete restrict;
  alter table public.referrals add column if not exists referred_participant_id uuid references public.participants(participant_id) on delete restrict;
  update public.referrals r set referrer_participant_id = p.participant_id from public.profiles p where r.referrer_user_id = p.user_id and r.referrer_participant_id is null;
  update public.referrals r set referred_participant_id = p.participant_id from public.profiles p where r.referred_user_id = p.user_id and r.referred_participant_id is null;
  create index if not exists referrals_referrer_participant_idx on public.referrals(referrer_participant_id);
  create index if not exists referrals_referred_participant_idx on public.referrals(referred_participant_id);
end $$;

-- Keep invitation/account linkage tied to an existing participant. Auth metadata is only used to
-- locate the intended record; the email is checked to prevent linking the wrong account.
create or replace function public.link_auth_user_to_participant()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_participant_id uuid; v_email text;
begin
  begin v_participant_id := nullif(new.raw_user_meta_data ->> 'participant_id','')::uuid;
  exception when invalid_text_representation then return new; end;
  if v_participant_id is null then return new; end if;
  select lower(email) into v_email from public.participants where participant_id = v_participant_id;
  if not found then return new; end if;
  if v_email is not null and v_email <> lower(coalesce(new.email,'')) then
    raise exception 'Invite email does not match participant record.' using errcode = '23514';
  end if;
  perform set_config('app.participant_link_authorized','true',true);
  update public.participants set auth_user_id = new.id, email = coalesce(email,new.email), updated_at = now()
  where participant_id = v_participant_id and (auth_user_id is null or auth_user_id = new.id);
  if not found then raise exception 'Participant is already linked to another account.' using errcode = '23505'; end if;
  return new;
end;
$$;
create trigger auth_user_link_participant after insert on auth.users
for each row execute function public.link_auth_user_to_participant();

create or replace function public.sync_participant_auth_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.email is distinct from new.email then
    update public.participants set email=new.email,updated_at=now() where auth_user_id=new.id;
  end if;
  return new;
end;
$$;
create trigger auth_user_email_to_participant after update of email on auth.users
for each row when (old.email is distinct from new.email) execute function public.sync_participant_auth_email();

-- Package-specific payment requirements are configurable. Existing/unknown packages default to false;
-- admins must configure requirements before using them to gate activation.
alter table public.packages add column if not exists requires_payment_before_activation boolean not null default false;
alter table public.packages add column if not exists activation_requirement_configured boolean not null default false;
alter table public.batches add column if not exists capacity integer check (capacity is null or capacity > 0);
update public.packages set requires_payment_before_activation=false,activation_requirement_configured=true where upper(code)='CASUAL';

-- Membership periods are versioned records. Existing subscriptions remain intact and are mapped.
create table if not exists public.memberships (
  membership_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  package_id uuid not null references public.packages(package_id) on delete restrict,
  status public.subscription_status not null default 'active',
  starts_on date not null,
  renews_on date,
  ends_on date,
  package_name_snapshot text not null,
  price_paise_snapshot integer check (price_paise_snapshot is null or price_paise_snapshot >= 0),
  legacy_snapshot_unverified boolean not null default false,
  payment_required boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists memberships_participant_period_idx on public.memberships(participant_id, starts_on desc);
create trigger memberships_updated_at before update on public.memberships for each row execute function public.set_updated_at();
insert into public.memberships (participant_id, package_id, status, starts_on, renews_on, ends_on, package_name_snapshot, price_paise_snapshot, legacy_snapshot_unverified, created_by, created_at, updated_at)
select s.participant_id, s.package_id, s.status, s.starts_on, s.renews_on, s.ends_on, p.name, null, true, s.created_by, s.created_at, s.updated_at
from public.subscriptions s join public.packages p on p.package_id = s.package_id
where s.participant_id is not null
  and not exists (select 1 from public.memberships m where m.participant_id = s.participant_id and m.package_id = s.package_id and m.starts_on = s.starts_on);
alter table public.payment_records add column if not exists membership_id uuid references public.memberships(membership_id) on delete restrict;
update public.payment_records pr set membership_id = m.membership_id
from public.subscriptions s join public.memberships m on m.participant_id = s.participant_id and m.package_id = s.package_id and m.starts_on = s.starts_on
where pr.subscription_id = s.subscription_id and pr.membership_id is null;

-- Historical batch assignment rows are retained. New assignments are inserted, not overwritten.
create table if not exists public.participant_batch_assignments (
  assignment_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  batch_id uuid not null references public.batches(batch_id) on delete restrict,
  starts_on date not null,
  ends_on date,
  assigned_facilitator_id uuid references public.profiles(user_id) on delete set null,
  change_reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists participant_batch_current_idx on public.participant_batch_assignments(participant_id, starts_on desc, ends_on);
insert into public.participant_batch_assignments (participant_id,batch_id,starts_on,ends_on,assigned_facilitator_id,created_at)
select bm.participant_id,bm.batch_id,bm.starts_on,bm.ends_on,b.facilitator_user_id,bm.created_at
from public.batch_members bm join public.batches b on b.batch_id = bm.batch_id
where bm.participant_id is not null
  and not exists (select 1 from public.participant_batch_assignments a where a.participant_id=bm.participant_id and a.batch_id=bm.batch_id and a.starts_on=bm.starts_on);

-- Keep facilitator scoping compatible with both legacy assignments and canonical participants.
create or replace function public.is_assigned_facilitator_for_user(_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role('facilitator'::public.app_role) and (
    exists (select 1 from public.batches b join public.batch_members bm on bm.batch_id=b.batch_id
      where b.facilitator_user_id=(select auth.uid()) and bm.user_id=_user_id
        and bm.starts_on <= current_date and (bm.ends_on is null or bm.ends_on >= current_date))
    or exists (select 1 from public.participants p join public.participant_batch_assignments a on a.participant_id=p.participant_id
      join public.batches b on b.batch_id=a.batch_id where p.auth_user_id=_user_id
        and b.facilitator_user_id=(select auth.uid()) and a.starts_on <= current_date
        and (a.ends_on is null or a.ends_on >= current_date))
  );
$$;

create table if not exists public.membership_pauses (
  pause_id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(membership_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  pause_start date not null,
  expected_resume date,
  reason text not null check (length(btrim(reason)) > 0),
  internal_notes text,
  approved_by uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null default now(),
  actual_resume date,
  created_at timestamptz not null default now(),
  check (expected_resume is null or expected_resume >= pause_start),
  check (actual_resume is null or actual_resume >= pause_start)
);
create index if not exists membership_pauses_open_idx on public.membership_pauses(participant_id, expected_resume) where actual_resume is null;

create unique index if not exists membership_one_open_pause on public.membership_pauses(membership_id) where actual_resume is null;

create table if not exists public.membership_cancellations (
  cancellation_id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(membership_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  cancellation_date date not null,
  reason text not null check (length(btrim(reason)) > 0),
  requested_by text not null check (length(btrim(requested_by)) > 0),
  processed_by uuid not null references auth.users(id) on delete restrict,
  effective_date date not null,
  created_at timestamptz not null default now()
);

-- Explicit roster snapshots are idempotent and can be marked removed with a reason, never deleted.
create table if not exists public.session_participants (
  session_participant_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  roster_status text not null default 'expected' check (roster_status in ('expected','removed','completed')),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(session_id,participant_id)
);
create trigger session_participants_updated_at before update on public.session_participants for each row execute function public.set_updated_at();

-- Convert payment_records into transaction rows alongside legacy records; invoices/refunds are separate.
create table if not exists public.invoices (
  invoice_id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  membership_id uuid references public.memberships(membership_id) on delete restrict,
  invoice_date date not null default current_date,
  due_date date,
  total_amount_paise integer not null check (total_amount_paise >= 0),
  tax_amount_paise integer not null default 0 check (tax_amount_paise >= 0),
  final_payable_paise integer not null check (final_payable_paise >= 0),
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','overdue','cancelled','refunded')),
  invoice_document_url text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (final_payable_paise = total_amount_paise + tax_amount_paise)
);
create sequence if not exists public.invoice_number_seq start with 1 increment by 1;
create or replace function public.assign_invoice_number()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.invoice_number is null or btrim(new.invoice_number)='' then
    new.invoice_number := 'UMR-PRO-' || lpad(nextval('public.invoice_number_seq')::text,6,'0');
  end if;
  return new;
end;
$$;
create trigger invoices_assign_number before insert on public.invoices for each row execute function public.assign_invoice_number();
create index if not exists invoices_participant_idx on public.invoices(participant_id, invoice_date desc);
create trigger invoices_updated_at before update on public.invoices for each row execute function public.set_updated_at();

create table if not exists public.payments (
  payment_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,
  paid_at timestamptz,
  amount_paise integer not null check (amount_paise > 0),
  payment_method text,
  transaction_reference text,
  status text not null default 'pending' check (status in ('pending','confirmed','failed','reversed')),
  proof_url text,
  recorded_by uuid references auth.users(id) on delete set null,
  confirmed_by uuid references auth.users(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists payments_invoice_idx on public.payments(invoice_id, created_at);
create index if not exists payments_participant_idx on public.payments(participant_id, paid_at desc);

create or replace function public.refresh_invoice_payment_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_invoice uuid; v_received bigint; v_total bigint; v_status text; v_due date;
begin
  v_invoice := case when tg_op='DELETE' then old.invoice_id else new.invoice_id end;
  select final_payable_paise,status,due_date into v_total,v_status,v_due from public.invoices where invoice_id=v_invoice;
  if not found or v_status in ('draft','cancelled','refunded') then return null; end if;
  select v_total + coalesce(sum(case when status='approved' and adjustment_kind='debit' then amount_paise when status='approved' and adjustment_kind='credit' then -amount_paise else 0 end),0)
    into v_total from public.invoice_adjustments where invoice_id=v_invoice;
  select coalesce(sum(amount_paise),0) into v_received from public.payments where invoice_id=v_invoice and status='confirmed';
  if v_received >= v_total then
    update public.invoices set status='paid' where invoice_id=v_invoice and status <> 'paid';
  elsif v_received > 0 then
    update public.invoices set status='partially_paid' where invoice_id=v_invoice and status <> 'partially_paid';
  elsif v_due is not null and v_due < current_date then
    update public.invoices set status='overdue' where invoice_id=v_invoice and status in ('issued','partially_paid','overdue');
  elsif v_status in ('partially_paid','paid','overdue') then
    update public.invoices set status='issued' where invoice_id=v_invoice;
  end if;
  return null;
end;
$$;
create trigger payments_refresh_invoice after insert or update or delete on public.payments
for each row execute function public.refresh_invoice_payment_status();

create table if not exists public.refunds (
  refund_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  payment_id uuid not null references public.payments(payment_id) on delete restrict,
  invoice_id uuid references public.invoices(invoice_id) on delete restrict,
  amount_paise integer not null check (amount_paise > 0),
  reason text not null check (length(btrim(reason)) > 0),
  refunded_at timestamptz,
  status text not null default 'pending' check (status in ('pending','confirmed','failed')),
  transaction_reference text,
  processed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists refunds_participant_idx on public.refunds(participant_id, created_at desc);

create table if not exists public.invoice_adjustments (
  adjustment_id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  adjustment_kind text not null check (adjustment_kind in ('credit','debit')),
  amount_paise integer not null check (amount_paise > 0),
  reason text not null check (length(btrim(reason)) > 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status='approved') = (approved_by is not null and approved_at is not null))
);
create index if not exists invoice_adjustments_invoice_idx on public.invoice_adjustments(invoice_id,status);
create trigger adjustments_refresh_invoice after insert or update or delete on public.invoice_adjustments
for each row execute function public.refresh_invoice_payment_status();

create or replace function public.guard_issued_invoice_amounts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (new.participant_id is distinct from old.participant_id
    or new.membership_id is distinct from old.membership_id or new.total_amount_paise is distinct from old.total_amount_paise
    or new.tax_amount_paise is distinct from old.tax_amount_paise or new.final_payable_paise is distinct from old.final_payable_paise
    or new.invoice_date is distinct from old.invoice_date) then
    raise exception 'Issued invoice amounts and ownership are immutable; use an approved invoice adjustment.' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger invoices_immutable_after_issue before update on public.invoices
for each row execute function public.guard_issued_invoice_amounts();

create or replace view public.invoice_balances with (security_barrier=true) as
select i.invoice_id, i.invoice_number, i.participant_id, i.membership_id, i.invoice_date, i.due_date, i.status,
       i.final_payable_paise,
       coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise
                         when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)::bigint as approved_adjustments_paise,
       coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0)::bigint as total_received_paise,
       (i.final_payable_paise + coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise
                         when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)
        - coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0))::bigint as amount_due_paise,
       coalesce((select sum(r.amount_paise) from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed'),0)::bigint as total_refunded_paise
from public.invoices i left join public.invoice_adjustments a on a.invoice_id=i.invoice_id
group by i.invoice_id
having public.is_finance_or_admin() or exists (select 1 from public.participants p where p.participant_id=i.participant_id and p.auth_user_id=(select auth.uid()));
grant select on public.invoice_balances to authenticated;

create table if not exists public.participant_notes (
  note_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  note text not null check (length(btrim(note)) > 0),
  note_scope text not null default 'internal' check (note_scope in ('internal','facilitator')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists participant_notes_participant_idx on public.participant_notes(participant_id, created_at desc);

-- Internal notes are moved off the member-readable profile row. Preserve them without inventing
-- an author where the legacy profile field did not record one.
create or replace function public.guard_profile_notes_admin_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and new.profile_notes is distinct from old.profile_notes and not public.is_admin() then
    raise exception 'Only an administrator may change profile notes.' using errcode='42501';
  end if;
  return new;
end;
$$;
insert into public.participant_notes(participant_id,note,note_scope,created_by,created_at)
select p.participant_id, p.profile_notes, 'internal', null, p.updated_at
from public.profiles p where p.participant_id is not null and nullif(btrim(p.profile_notes),'') is not null;
update public.profiles set profile_notes=null where profile_notes is not null;

create table if not exists public.participant_communications (
  communication_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  message_type text not null,
  channel text not null,
  subject text,
  message_summary text not null,
  message_url text,
  status text,
  sent_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists participant_communications_participant_idx on public.participant_communications(participant_id, created_at desc);

create table if not exists public.community_event_registrations (
  registration_id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.community_events(event_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  status text not null default 'registered' check (status in ('registered','cancelled','attended','no_show')),
  registered_at timestamptz not null default now(),
  unique(event_id,participant_id)
);

create table if not exists public.participant_activity (
  activity_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists participant_activity_participant_idx on public.participant_activity(participant_id, created_at desc);

-- Idempotent roster synchronizer for a single session. Session creation/assignment workflows call this
-- after creating or changing schedules; existing/completed session history is never deleted.
create or replace function public.sync_session_participant_roster(_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_session public.sessions%rowtype; v_day date;
begin
  if not public.is_admin() and coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Only an administrator or trusted scheduler can synchronize session rosters.' using errcode='42501';
  end if;
  select * into v_session from public.sessions where session_id=_session_id;
  if not found then raise exception 'Session not found.' using errcode='P0002'; end if;
  if v_session.status <> 'upcoming' then return; end if;
  select (v_session.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date into v_day
  from public.batches b where b.batch_id=v_session.batch_id;

  update public.session_participants sp set roster_status='removed', reason='No longer eligible for this session date.'
  where sp.session_id=_session_id and sp.roster_status='expected' and not exists (
    select 1 from public.participants p
    join public.participant_batch_assignments a on a.participant_id=p.participant_id and a.batch_id=v_session.batch_id
    join public.memberships m on m.participant_id=p.participant_id and m.status='active'
    where p.participant_id=sp.participant_id and p.registration_status='active' and p.administrative_status='active'
      and a.starts_on <= v_day and (a.ends_on is null or a.ends_on >= v_day)
      and m.starts_on <= v_day and (m.ends_on is null or m.ends_on >= v_day)
      and not exists (select 1 from public.membership_pauses pause where pause.membership_id=m.membership_id
        and pause.pause_start <= v_day and (pause.actual_resume is null or v_day < pause.actual_resume))
      and not exists (select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date <= v_day)
  );

  insert into public.session_participants(session_id,participant_id,roster_status)
  select _session_id,p.participant_id,'expected'
  from public.participants p
  join public.participant_batch_assignments a on a.participant_id=p.participant_id and a.batch_id=v_session.batch_id
  join public.memberships m on m.participant_id=p.participant_id and m.status='active'
  where p.registration_status='active' and p.administrative_status='active'
    and a.starts_on <= v_day and (a.ends_on is null or a.ends_on >= v_day)
    and m.starts_on <= v_day and (m.ends_on is null or m.ends_on >= v_day)
    and not exists (select 1 from public.membership_pauses pause where pause.membership_id=m.membership_id
      and pause.pause_start <= v_day and (pause.actual_resume is null or v_day < pause.actual_resume))
    and not exists (select 1 from public.membership_cancellations c where c.membership_id=m.membership_id and c.effective_date <= v_day)
  on conflict (session_id,participant_id) do update set roster_status='expected',reason=null
  where public.session_participants.roster_status='removed';
end;
$$;
revoke all on function public.sync_session_participant_roster(uuid) from public, anon;
grant execute on function public.sync_session_participant_roster(uuid) to authenticated, service_role;

-- Expiry worker: invoke from a trusted scheduled job. It never archives participants or deletes records.
create or replace function public.apply_scheduled_membership_statuses()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_changed integer;
begin
  if coalesce(auth.role(),'') <> 'service_role' and not public.is_admin() then
    raise exception 'Only an administrator or trusted scheduler can update scheduled membership states.' using errcode='42501';
  end if;
  update public.memberships set status='cancelled',updated_at=now()
  where status not in ('cancelled','expired') and exists (select 1 from public.membership_cancellations c where c.membership_id=memberships.membership_id and c.effective_date <= current_date);
  get diagnostics v_count = row_count;
  update public.memberships set status='paused',updated_at=now()
  where status='active' and exists (select 1 from public.membership_pauses p where p.membership_id=memberships.membership_id and p.actual_resume is null and p.pause_start <= current_date);
  get diagnostics v_changed = row_count; v_count := v_count + v_changed;
  update public.memberships set status='expired',updated_at=now()
  where status in ('active','paused') and ends_on is not null and ends_on < current_date
    and not exists (select 1 from public.membership_cancellations c where c.membership_id=memberships.membership_id and c.effective_date <= current_date);
  get diagnostics v_changed = row_count; v_count := v_count + v_changed;
  return v_count;
end;
$$;
revoke all on function public.apply_scheduled_membership_statuses() from public, anon;
grant execute on function public.apply_scheduled_membership_statuses() to authenticated, service_role;

create unique index if not exists membership_one_cancellation on public.membership_cancellations(membership_id);
create or replace function public.pause_participant_membership(_membership_id uuid,_pause_start date,_expected_resume date,_reason text,_internal_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships%rowtype; v_actor uuid; v_pause uuid; v_session record;
begin
  if not public.is_admin() then raise exception 'Administrator role required.' using errcode='42501'; end if;
  v_actor:=auth.uid();
  select * into v_m from public.memberships where membership_id=_membership_id for update;
  if not found or v_m.status <> 'active' then raise exception 'Only an active membership can be paused.' using errcode='23514'; end if;
  if _pause_start is null or nullif(btrim(coalesce(_reason,'')),'') is null or (_expected_resume is not null and _expected_resume < _pause_start) then raise exception 'Pause start, reason, or expected resume date is invalid.' using errcode='22023'; end if;
  insert into public.membership_pauses(membership_id,participant_id,pause_start,expected_resume,reason,internal_notes,approved_by)
  values(_membership_id,v_m.participant_id,_pause_start,_expected_resume,btrim(_reason),nullif(btrim(_internal_notes),''),v_actor) returning pause_id into v_pause;
  if _pause_start <= current_date then update public.memberships set status='paused' where membership_id=_membership_id; end if;
  insert into public.participant_activity(participant_id,action,reason,actor_user_id)
  values(v_m.participant_id,'membership_paused',btrim(_reason),v_actor);
  for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id
    where a.participant_id=v_m.participant_id and s.starts_at>now() loop
    perform public.sync_session_participant_roster(v_session.session_id);
  end loop;
  if _pause_start>current_date then
    for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id
      where a.participant_id=v_m.participant_id and s.starts_at>=(_pause_start::timestamp at time zone 'UTC') loop
      perform public.sync_session_participant_roster(v_session.session_id);
    end loop;
  end if;
  return v_pause;
end;
$$;
create or replace function public.resume_participant_membership(_membership_id uuid,_actual_resume date default current_date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships%rowtype; v_pause public.membership_pauses%rowtype; v_session record; v_status public.subscription_status;
begin
  if not public.is_admin() then raise exception 'Administrator role required.' using errcode='42501'; end if;
  select * into v_m from public.memberships where membership_id=_membership_id for update;
  if not found then raise exception 'Membership not found.' using errcode='P0002'; end if;
  select * into v_pause from public.membership_pauses where membership_id=_membership_id and actual_resume is null order by approved_at desc limit 1 for update;
  if not found then raise exception 'No open pause exists.' using errcode='23514'; end if;
  if _actual_resume < v_pause.pause_start then raise exception 'Resume date cannot precede pause start.' using errcode='22023'; end if;
  update public.membership_pauses set actual_resume=_actual_resume where pause_id=v_pause.pause_id;
  v_status := case when v_m.ends_on is not null and v_m.ends_on < _actual_resume then 'expired'::public.subscription_status else 'active'::public.subscription_status end;
  update public.memberships set status=v_status where membership_id=_membership_id;
  insert into public.participant_activity(participant_id,action,after_data,actor_user_id)
  values(v_m.participant_id,'membership_resumed',jsonb_build_object('actual_resume',_actual_resume,'membership_status',v_status),auth.uid());
  for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id
    where a.participant_id=v_m.participant_id and s.starts_at>now() loop
    perform public.sync_session_participant_roster(v_session.session_id);
  end loop;
  return v_status='active';
end;
$$;
create or replace function public.cancel_participant_membership(_membership_id uuid,_cancellation_date date,_reason text,_requested_by text,_effective_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_m public.memberships%rowtype; v_id uuid; v_session record;
begin
  if not public.is_admin() then raise exception 'Administrator role required.' using errcode='42501'; end if;
  select * into v_m from public.memberships where membership_id=_membership_id for update;
  if not found or v_m.status in ('cancelled','expired') then raise exception 'This membership cannot be cancelled in its current state.' using errcode='23514'; end if;
  if _cancellation_date is null or _effective_date is null or nullif(btrim(coalesce(_reason,'')),'') is null or nullif(btrim(coalesce(_requested_by,'')),'') is null then
    raise exception 'Cancellation date, reason, requester, and effective date are required.' using errcode='22023';
  end if;
  insert into public.membership_cancellations(membership_id,participant_id,cancellation_date,reason,requested_by,processed_by,effective_date)
  values(_membership_id,v_m.participant_id,_cancellation_date,btrim(_reason),btrim(_requested_by),auth.uid(),_effective_date) returning cancellation_id into v_id;
  if _effective_date <= current_date then update public.memberships set status='cancelled' where membership_id=_membership_id; end if;
  insert into public.participant_activity(participant_id,action,reason,actor_user_id)
  values(v_m.participant_id,'membership_cancellation_recorded',btrim(_reason),auth.uid());
  for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id
    where a.participant_id=v_m.participant_id and s.starts_at>now() loop
    perform public.sync_session_participant_roster(v_session.session_id);
  end loop;
  if _effective_date>current_date then
    for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id
      where a.participant_id=v_m.participant_id and s.starts_at>=(_effective_date::timestamp at time zone 'UTC') loop
      perform public.sync_session_participant_roster(v_session.session_id);
    end loop;
  end if;
  return v_id;
end;
$$;
revoke all on function public.pause_participant_membership(uuid,date,date,text,text), public.resume_participant_membership(uuid,date), public.cancel_participant_membership(uuid,date,text,text,date) from public, anon;
grant execute on function public.pause_participant_membership(uuid,date,date,text,text), public.resume_participant_membership(uuid,date), public.cancel_participant_membership(uuid,date,text,text,date) to authenticated;

-- Cashback remains review-only until a separately approved policy is configured.
alter table public.cashback_policy_versions add column if not exists approved_by uuid references auth.users(id) on delete set null;
alter table public.cashback_policy_versions add column if not exists approved_at timestamptz;
alter table public.cashback_policy_versions add column if not exists automatic_calculation_enabled boolean not null default false;
alter table public.cashback_items add column if not exists participant_id uuid references public.participants(participant_id) on delete restrict;
update public.cashback_items ci set participant_id = p.participant_id from public.profiles p where ci.user_id = p.user_id and ci.participant_id is null;
create index if not exists cashback_items_participant_idx on public.cashback_items(participant_id, cashback_run_id desc);

-- Activation remains data-driven: package requirements and the required onboarding fields are
-- configurable. The default only requires a name. Non-Casual packages must be configured by an
-- administrator before activation can be evaluated; Casual is explicitly payment-free.
create table if not exists public.participant_activation_config (
  config_id boolean primary key default true check (config_id),
  required_profile_fields text[] not null default array['full_name']::text[] check (required_profile_fields <@ array['full_name','email','phone','whatsapp_number','date_of_birth','guardian_name','guardian_contact','city','instrument_or_style','experience_level']::text[]),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.participant_activation_config(config_id) values (true) on conflict (config_id) do nothing;
update public.packages set requires_payment_before_activation=false, activation_requirement_configured=true where code='casual';

create or replace function public.participant_activation_ready(_participant_id uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_part public.participants%rowtype; v_mem public.memberships%rowtype; v_requires_payment boolean; v_configured boolean; v_fields text[]; v_data jsonb; v_field text;
begin
  select * into v_part from public.participants where participant_id=_participant_id;
  if not found then return false; end if;
  select required_profile_fields into v_fields from public.participant_activation_config where config_id=true;
  v_data := to_jsonb(v_part) || coalesce((select to_jsonb(d) - 'participant_id' from public.participant_private_details d where d.participant_id=_participant_id), '{}'::jsonb);
  foreach v_field in array coalesce(v_fields, array['full_name']::text[]) loop
    if nullif(btrim(coalesce(v_data ->> v_field,'')),'') is null then return false; end if;
  end loop;
  if v_part.onboarding_completed_at is null then return false; end if;
  select * into v_mem from public.memberships m where m.participant_id=_participant_id and m.status='active'
    and m.starts_on <= current_date and (m.ends_on is null or m.ends_on >= current_date)
    order by m.starts_on desc limit 1;
  if not found then return false; end if;
  select requires_payment_before_activation, activation_requirement_configured into v_requires_payment,v_configured
  from public.packages where package_id=v_mem.package_id;
  if not coalesce(v_configured,false) then
    if upper(coalesce((select code from public.packages where package_id=v_mem.package_id),''))='CASUAL' then
      v_requires_payment:=false;
    else
      return false;
    end if;
  end if;
  if not exists (select 1 from public.participant_batch_assignments a join public.batches b on b.batch_id=a.batch_id
    where a.participant_id=_participant_id and a.starts_on <= current_date and (a.ends_on is null or a.ends_on >= current_date) and b.active)
    and not (v_part.flexible_arrangement_approved and nullif(btrim(v_part.flexible_arrangement_reason),'') is not null) then return false; end if;
  if coalesce(v_requires_payment,false)
    and not coalesce(v_part.active_exception_approved_at is not null and v_part.active_exception_approved_by is not null and nullif(btrim(v_part.active_exception_reason),'') is not null,false)
    and not exists (select 1 from public.invoice_balances i where i.membership_id=v_mem.membership_id and i.status <> 'cancelled' and i.amount_due_paise <= 0)
  then return false; end if;
  return true;
end;
$$;

create or replace function public.prepare_participant_enrollment(
  _participant_id uuid, _package_id uuid, _starts_on date, _batch_id uuid default null,
  _flexible_reason text default null, _renews_on date default null, _ends_on date default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_part public.participants%rowtype; v_pkg public.packages%rowtype; v_batch public.batches%rowtype;
  v_membership uuid; v_invoice uuid; v_actor uuid; v_assigned integer;
begin
  if not public.is_admin() then raise exception 'Administrator role required.' using errcode='42501'; end if;
  v_actor := auth.uid();
  if _participant_id is null or _package_id is null or _starts_on is null or _starts_on>current_date or (_ends_on is not null and _ends_on < _starts_on)
    or (_renews_on is not null and _renews_on < _starts_on) then raise exception 'Check enrollment dates and references; backdated and future enrollments must use the package-change workflow.' using errcode='22023'; end if;
  select * into v_part from public.participants where participant_id=_participant_id for update;
  if not found then raise exception 'Participant not found.' using errcode='P0002'; end if;
  if v_part.registration_status not in ('lead','onboarding','active') then raise exception 'Archived participants cannot be enrolled; restore them explicitly first.' using errcode='23514'; end if;
  if v_part.registration_status='active' and exists (select 1 from public.memberships m where m.participant_id=_participant_id and m.status='active' and m.starts_on<=current_date and (m.ends_on is null or m.ends_on>=current_date)) then
    raise exception 'An active membership already exists; use the package-change workflow.' using errcode='23514';
  end if;
  if v_part.registration_status='active' and exists(select 1 from public.memberships m where m.participant_id=_participant_id and m.status in ('paused','cancelled','expired')) then
    raise exception 'A participant with membership history must use the package-change workflow.' using errcode='23514';
  end if;
  select * into v_pkg from public.packages where package_id=_package_id and active for share;
  if not found then raise exception 'Active package not found.' using errcode='P0002'; end if;
  if _batch_id is null and nullif(btrim(coalesce(_flexible_reason,'')),'') is null then
    raise exception 'Choose a batch or record the approved flexible arrangement reason.' using errcode='22023';
  end if;
  if _batch_id is not null then
    select * into v_batch from public.batches where batch_id=_batch_id and active for update;
    if not found then raise exception 'Batch is not active.' using errcode='23514'; end if;
    if v_batch.capacity is not null then
      select count(*) into v_assigned from public.participant_batch_assignments a
      where a.batch_id=_batch_id and a.starts_on <= _starts_on and (a.ends_on is null or a.ends_on >= _starts_on);
      if v_assigned >= v_batch.capacity then raise exception 'Batch is at capacity.' using errcode='23514'; end if;
    end if;
  end if;
  select membership_id into v_membership from public.memberships
  where participant_id=_participant_id and package_id=_package_id and starts_on=_starts_on limit 1;
  if v_membership is not null then
    select invoice_id into v_invoice from public.invoices where membership_id=v_membership order by created_at limit 1;
    return jsonb_build_object('membership_id',v_membership,'invoice_id',v_invoice,'already_exists',true);
  end if;
  insert into public.memberships(participant_id,package_id,status,starts_on,renews_on,ends_on,package_name_snapshot,price_paise_snapshot,payment_required,created_by)
  values (_participant_id,_package_id,'active',_starts_on,_renews_on,_ends_on,v_pkg.name,v_pkg.monthly_fee_paise,v_pkg.requires_payment_before_activation,v_actor)
  returning membership_id into v_membership;
  if _batch_id is not null then
    insert into public.participant_batch_assignments(participant_id,batch_id,starts_on,assigned_facilitator_id,created_by)
    values (_participant_id,_batch_id,_starts_on,v_batch.facilitator_user_id,v_actor);
    update public.participants set flexible_arrangement_approved=false,flexible_arrangement_reason=null where participant_id=_participant_id;
  else
    update public.participants set flexible_arrangement_approved=true,flexible_arrangement_reason=btrim(_flexible_reason) where participant_id=_participant_id;
  end if;
  if v_pkg.monthly_fee_paise > 0 then
    insert into public.invoices(participant_id,membership_id,total_amount_paise,tax_amount_paise,final_payable_paise,status,created_by)
    values (_participant_id,v_membership,v_pkg.monthly_fee_paise,0,v_pkg.monthly_fee_paise,'draft',v_actor)
    returning invoice_id into v_invoice;
  end if;
  if v_part.onboarding_completed_at is not null and public.participant_activation_ready(_participant_id) then
    update public.participants set registration_status='active' where participant_id=_participant_id;
  else
    update public.participants set registration_status='onboarding' where participant_id=_participant_id;
  end if;
  insert into public.participant_activity(participant_id,action,after_data,actor_user_id)
  values (_participant_id,'membership_created',jsonb_build_object('membership_id',v_membership,'package_id',_package_id),v_actor);
  return jsonb_build_object('membership_id',v_membership,'invoice_id',v_invoice,'already_exists',false);
end;
$$;
revoke all on function public.prepare_participant_enrollment(uuid,uuid,date,uuid,text,date,date) from public, anon;
grant execute on function public.prepare_participant_enrollment(uuid,uuid,date,uuid,text,date,date) to authenticated;

create or replace function public.replace_participant_membership(
  _participant_id uuid,_old_membership_id uuid,_package_id uuid,_starts_on date default current_date,
  _renews_on date default null,_ends_on date default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_part public.participants%rowtype; v_old public.memberships%rowtype; v_pkg public.packages%rowtype; v_new uuid; v_invoice uuid; v_session record;
begin
  if not public.is_admin() then raise exception 'Administrator role required.' using errcode='42501'; end if;
  if _starts_on is null or _starts_on>current_date or (_ends_on is not null and _ends_on<_starts_on) or (_renews_on is not null and _renews_on<_starts_on) then
    raise exception 'Package changes must use a valid effective date no later than today.' using errcode='22023';
  end if;
  select * into v_part from public.participants where participant_id=_participant_id for update;
  if not found then raise exception 'Participant not found.' using errcode='P0002'; end if;
  select * into v_old from public.memberships where membership_id=_old_membership_id and participant_id=_participant_id for update;
  if not found or v_old.status<>'active' or v_old.starts_on>=_starts_on then raise exception 'Select an active prior membership that started before the package change date.' using errcode='23514'; end if;
  select * into v_pkg from public.packages where package_id=_package_id and active for share;
  if not found then raise exception 'Active package not found.' using errcode='P0002'; end if;
  if exists(select 1 from public.memberships where participant_id=_participant_id and package_id=_package_id and starts_on=_starts_on) then
    select membership_id into v_new from public.memberships where participant_id=_participant_id and package_id=_package_id and starts_on=_starts_on limit 1;
    select invoice_id into v_invoice from public.invoices where membership_id=v_new order by created_at limit 1;
    return jsonb_build_object('membership_id',v_new,'invoice_id',v_invoice,'already_exists',true);
  end if;
  update public.memberships set status='expired',ends_on=_starts_on-1 where membership_id=_old_membership_id;
  insert into public.memberships(participant_id,package_id,status,starts_on,renews_on,ends_on,package_name_snapshot,price_paise_snapshot,payment_required,created_by)
  values(_participant_id,_package_id,'active',_starts_on,_renews_on,_ends_on,v_pkg.name,v_pkg.monthly_fee_paise,v_pkg.requires_payment_before_activation,auth.uid()) returning membership_id into v_new;
  if v_pkg.monthly_fee_paise>0 then
    insert into public.invoices(participant_id,membership_id,total_amount_paise,tax_amount_paise,final_payable_paise,status,created_by)
    values(_participant_id,v_new,v_pkg.monthly_fee_paise,0,v_pkg.monthly_fee_paise,'draft',auth.uid()) returning invoice_id into v_invoice;
  end if;
  if v_part.onboarding_completed_at is not null and public.participant_activation_ready(_participant_id) then
    update public.participants set registration_status='active' where participant_id=_participant_id;
  else
    update public.participants set registration_status='onboarding' where participant_id=_participant_id;
  end if;
  insert into public.participant_activity(participant_id,action,after_data,actor_user_id)
  values(_participant_id,'membership_package_changed',jsonb_build_object('previous_membership_id',_old_membership_id,'membership_id',v_new,'package_id',_package_id),auth.uid());
  for v_session in select distinct s.session_id from public.sessions s join public.participant_batch_assignments a on a.batch_id=s.batch_id where a.participant_id=_participant_id and s.starts_at>now() and s.status='upcoming' loop
    perform public.sync_session_participant_roster(v_session.session_id);
  end loop;
  return jsonb_build_object('membership_id',v_new,'invoice_id',v_invoice,'already_exists',false);
end;
$$;
revoke all on function public.replace_participant_membership(uuid,uuid,uuid,date,date,date) from public,anon;
grant execute on function public.replace_participant_membership(uuid,uuid,uuid,date,date,date) to authenticated;

create or replace function public.guard_participant_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_admin() and (new.registration_status='active' or new.registration_status='archived'
    or new.administrative_status='inactive' or new.flexible_arrangement_approved
    or new.active_exception_approved_by is not null or new.active_exception_approved_at is not null) then
    raise exception 'Only an administrator can activate/archive/deactivate participants or approve exceptions.' using errcode='42501';
  end if;
  if tg_op='UPDATE' and new.auth_user_id is distinct from old.auth_user_id
    and current_setting('app.participant_link_authorized',true) is distinct from 'true' and not public.is_admin() then
    raise exception 'Only an administrator can link a participant account.' using errcode='42501';
  end if;
  if tg_op='UPDATE' and (new.registration_status='archived' or new.administrative_status='inactive'
    or new.flexible_arrangement_approved is distinct from old.flexible_arrangement_approved
    or new.active_exception_approved_by is distinct from old.active_exception_approved_by
    or new.active_exception_approved_at is distinct from old.active_exception_approved_at)
    and (new.registration_status is distinct from old.registration_status or new.administrative_status is distinct from old.administrative_status
      or new.flexible_arrangement_approved is distinct from old.flexible_arrangement_approved
      or new.active_exception_approved_by is distinct from old.active_exception_approved_by
      or new.active_exception_approved_at is distinct from old.active_exception_approved_at)
    and not public.is_admin() then
    raise exception 'Only an administrator can approve flexible arrangements, exceptions, archiving, or inactivity.' using errcode='42501';
  end if;
  if new.registration_status='active' and not public.is_admin() then
    raise exception 'Only an administrator can activate a participant.' using errcode='42501';
  end if;
  if new.registration_status='active' and not public.participant_activation_ready(new.participant_id) then
    raise exception 'Participant activation requirements are not complete.' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger participants_guard_status before insert or update on public.participants
for each row execute function public.guard_participant_status();

-- RLS: participant rows are read by admins, finance, growth, linked members, and assigned facilitators;
-- private notes are separate and never exposed to member-facing queries.
alter table public.participant_private_details enable row level security;
alter table public.participant_payout_destinations enable row level security;
revoke all on public.participant_private_details, public.participant_payout_destinations from anon, authenticated;
grant select, insert, update on public.participant_private_details to authenticated;
grant select on public.participant_payout_destinations to authenticated;
create policy participant_private_details_admin_manage on public.participant_private_details for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy participant_private_details_self_read on public.participant_private_details for select to authenticated using (
 exists (select 1 from public.participants p where p.participant_id=participant_private_details.participant_id and p.auth_user_id=(select auth.uid()))
);
create policy payout_destination_finance_read on public.participant_payout_destinations for select to authenticated using (public.is_finance_or_admin());

alter table public.participant_activation_config enable row level security;
revoke all on public.participant_activation_config from anon, authenticated;
grant select, insert, update on public.participant_activation_config to authenticated;
create policy activation_config_admin_read on public.participant_activation_config for select to authenticated using (public.is_admin());
create policy activation_config_admin_manage on public.participant_activation_config for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.participants enable row level security;
alter table public.memberships enable row level security;
alter table public.participant_batch_assignments enable row level security;
alter table public.membership_pauses enable row level security;
alter table public.membership_cancellations enable row level security;
alter table public.session_participants enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.invoice_adjustments enable row level security;
alter table public.participant_notes enable row level security;
alter table public.participant_communications enable row level security;
alter table public.community_event_registrations enable row level security;
alter table public.participant_activity enable row level security;

revoke all on public.participants, public.memberships, public.participant_batch_assignments, public.membership_pauses,
 public.membership_cancellations, public.session_participants, public.invoices, public.payments, public.refunds, public.invoice_adjustments,
 public.participant_notes, public.participant_communications, public.community_event_registrations,
 public.participant_activity from anon, authenticated;

grant select on public.participants, public.memberships, public.participant_batch_assignments, public.session_participants,
 public.invoices, public.payments, public.refunds, public.invoice_adjustments, public.membership_pauses, public.membership_cancellations,
 public.participant_notes, public.participant_communications, public.community_event_registrations, public.participant_activity to authenticated;
grant insert, update on public.participants, public.memberships, public.participant_batch_assignments,
 public.membership_pauses, public.membership_cancellations, public.session_participants,
 public.invoices, public.payments, public.refunds, public.invoice_adjustments, public.participant_notes,
 public.participant_communications, public.community_event_registrations, public.participant_activity to authenticated;

grant execute on function public.is_admin(), public.is_finance_or_admin(), public.has_role(public.app_role) to authenticated;

create policy participants_read_scoped on public.participants for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
 or (public.has_role('facilitator'::public.app_role) and (public.is_assigned_facilitator_for_user(auth_user_id)
   or exists(select 1 from public.participant_batch_assignments a where a.participant_id=participants.participant_id and public.is_facilitator_for_batch(a.batch_id))))
);
create policy participants_insert_team on public.participants for insert to authenticated with check (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
);
create policy participants_self_read on public.participants for select to authenticated using (auth_user_id=(select auth.uid()));
create policy participants_update_admin_growth on public.participants for update to authenticated
using (public.is_admin() or public.has_role('community_growth'::public.app_role))
with check (public.is_admin() or public.has_role('community_growth'::public.app_role));
create policy participants_update_self on public.participants for update to authenticated
using (auth_user_id=(select auth.uid()))
with check (auth_user_id=(select auth.uid()));
create or replace function public.guard_participant_self_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid()=old.auth_user_id and not public.is_admin() and not public.has_role('community_growth'::public.app_role) then
    if new.participant_id is distinct from old.participant_id or new.participant_code is distinct from old.participant_code
      or new.auth_user_id is distinct from old.auth_user_id or new.registration_status is distinct from old.registration_status
      or new.administrative_status is distinct from old.administrative_status or new.active_exception_approved_by is distinct from old.active_exception_approved_by
      or new.active_exception_approved_at is distinct from old.active_exception_approved_at or new.flexible_arrangement_approved is distinct from old.flexible_arrangement_approved
      or new.flexible_arrangement_reason is distinct from old.flexible_arrangement_reason or new.onboarding_completed_at is distinct from old.onboarding_completed_at
      or new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by then
      raise exception 'Participants may update profile fields only.' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger participant_self_update_guard before update on public.participants for each row execute function public.guard_participant_self_update();

create or replace view public.facilitator_membership_directory with (security_barrier=true) as
select m.membership_id,m.participant_id,m.package_id,m.package_name_snapshot,m.status,m.starts_on,m.renews_on,m.ends_on
from public.memberships m join public.participants p on p.participant_id=m.participant_id
where p.auth_user_id is not null and public.is_assigned_facilitator_for_user(p.auth_user_id)
  and (public.is_admin() or public.has_role('community_growth'::public.app_role) or p.auth_user_id=(select auth.uid()));
grant select on public.facilitator_membership_directory to authenticated;

create or replace view public.team_facilitator_directory with (security_barrier=true) as
select p.user_id,p.full_name from public.profiles p
where exists (select 1 from public.user_roles r where r.user_id=p.user_id and r.role='facilitator')
  and (public.is_admin() or public.has_role('community_growth'::public.app_role));
grant select on public.team_facilitator_directory to authenticated;

create or replace view public.finance_participant_directory with (security_barrier=true) as
select participant_id,participant_code,full_name,email,phone
from public.participants
where public.is_finance_or_admin();
grant select on public.finance_participant_directory to authenticated;

create policy memberships_read_scoped on public.memberships for select to authenticated using (
 public.is_admin() or public.is_finance_or_admin() or public.has_role('community_growth'::public.app_role)
 or participant_id in (select participant_id from public.participants where auth_user_id = (select auth.uid()))
);
create policy memberships_admin_manage on public.memberships for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy assignments_read_scoped on public.participant_batch_assignments for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
 or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
 or public.is_facilitator_for_batch(batch_id)
);
create policy assignments_admin_manage on public.participant_batch_assignments for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy session_participants_read_scoped on public.session_participants for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
 or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
 or public.can_access_session(session_id)
);
create policy session_participants_admin_manage on public.session_participants for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy financial_records_read_scoped on public.invoices for select to authenticated using (
 public.is_finance_or_admin() or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
);
create policy invoices_finance_manage on public.invoices for all to authenticated using (public.is_finance_or_admin()) with check (public.is_finance_or_admin());
create policy payments_read_scoped on public.payments for select to authenticated using (
 public.is_finance_or_admin() or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
);
create policy payments_finance_manage on public.payments for all to authenticated using (public.is_finance_or_admin()) with check (public.is_finance_or_admin());
create policy refunds_read_scoped on public.refunds for select to authenticated using (
 public.is_finance_or_admin() or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
);
create policy refunds_finance_manage on public.refunds for all to authenticated using (public.is_finance_or_admin()) with check (public.is_finance_or_admin());
create policy invoice_adjustments_read_scoped on public.invoice_adjustments for select to authenticated using (
 public.is_finance_or_admin() or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
);
create policy invoice_adjustments_finance_manage on public.invoice_adjustments for all to authenticated
using (public.is_finance_or_admin()) with check (public.is_finance_or_admin());

create policy pause_admin_read on public.membership_pauses for select to authenticated using (public.is_admin());
create policy pause_admin_manage on public.membership_pauses for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy cancellation_admin_read on public.membership_cancellations for select to authenticated using (public.is_admin());
create policy cancellation_admin_manage on public.membership_cancellations for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy notes_staff_read on public.participant_notes for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role) or
 (note_scope='facilitator' and public.has_role('facilitator'::public.app_role) and exists (select 1 from public.participant_batch_assignments a where a.participant_id=participant_notes.participant_id and public.is_facilitator_for_batch(a.batch_id)))
);
create policy notes_staff_insert on public.participant_notes for insert to authenticated with check (
 public.is_admin() or public.has_role('community_growth'::public.app_role) or
 (note_scope='facilitator' and public.has_role('facilitator'::public.app_role) and exists (select 1 from public.participant_batch_assignments a where a.participant_id=participant_notes.participant_id and public.is_facilitator_for_batch(a.batch_id)))
);
create policy communications_growth_read on public.participant_communications for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
);
create policy communications_growth_manage on public.participant_communications for all to authenticated
using (public.is_admin() or public.has_role('community_growth'::public.app_role))
with check (public.is_admin() or public.has_role('community_growth'::public.app_role));

create policy event_registrations_read on public.community_event_registrations for select to authenticated using (
 public.is_admin() or public.has_role('community_growth'::public.app_role)
 or participant_id in (select participant_id from public.participants where auth_user_id=(select auth.uid()))
);
create policy event_registrations_manage on public.community_event_registrations for all to authenticated
using (public.is_admin() or public.has_role('community_growth'::public.app_role))
with check (public.is_admin() or public.has_role('community_growth'::public.app_role));

create policy activity_admin_growth_read on public.participant_activity for select to authenticated using (public.is_admin() or public.has_role('community_growth'::public.app_role));
create policy activity_admin_insert on public.participant_activity for insert to authenticated with check (public.is_admin());

-- Audit the sensitive new entities. Cashback policies continue to use immutable version controls.
create trigger participants_audit after insert or update on public.participants for each row execute function public.audit_sensitive_row('participant_id');
create trigger participant_private_details_audit after insert or update on public.participant_private_details for each row execute function public.audit_sensitive_row('participant_id');
create trigger memberships_audit after insert or update or delete on public.memberships for each row execute function public.audit_sensitive_row('membership_id');
create trigger participant_assignments_audit after insert or update or delete on public.participant_batch_assignments for each row execute function public.audit_sensitive_row('assignment_id');
create trigger invoices_audit after insert or update or delete on public.invoices for each row execute function public.audit_sensitive_row('invoice_id');
create trigger payments_audit after insert or update or delete on public.payments for each row execute function public.audit_sensitive_row('payment_id');
create trigger refunds_audit after insert or update or delete on public.refunds for each row execute function public.audit_sensitive_row('refund_id');
create trigger participant_notes_audit after insert or update or delete on public.participant_notes for each row execute function public.audit_sensitive_row('note_id');
create trigger participant_communications_audit after insert or update or delete on public.participant_communications for each row execute function public.audit_sensitive_row('communication_id');
create trigger membership_pauses_audit after insert or update or delete on public.membership_pauses for each row execute function public.audit_sensitive_row('pause_id');
create trigger membership_cancellations_audit after insert or update or delete on public.membership_cancellations for each row execute function public.audit_sensitive_row('cancellation_id');
create trigger session_participants_audit after insert or update or delete on public.session_participants for each row execute function public.audit_sensitive_row('session_participant_id');
create trigger invoice_adjustments_audit after insert or update or delete on public.invoice_adjustments for each row execute function public.audit_sensitive_row('adjustment_id');
create trigger event_registrations_audit after insert or update or delete on public.community_event_registrations for each row execute function public.audit_sensitive_row('registration_id');

comment on table public.participants is 'Canonical Udukku Music Room participant identity, independent of Supabase Auth.';
comment on column public.participants.registration_status is 'Registration workflow state; separate from each membership status.';
comment on table public.memberships is 'Historical membership periods; each package period is a separate record.';
comment on table public.payments is 'Individual received or pending payment transactions; refunds are separate records.';
comment on table public.refunds is 'Refund transactions kept separate from original payment amounts.';
comment on column public.cashback_policy_versions.automatic_calculation_enabled is 'Must remain false until Udukku approves a complete policy version.';
