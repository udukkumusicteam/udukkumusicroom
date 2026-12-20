-- Cashback workflow foundation. Rules are seeded as a draft only; no automatic calculations or payouts are enabled.
-- Reuses cashback_policy_versions, cashback_runs, cashback_items, cashback_payouts, canonical participants,
-- memberships, attendance, sessions, payment destinations, and notifications.

alter table public.cashback_policy_versions
  add column if not exists lifecycle_status text not null default 'draft'
    check (lifecycle_status in ('draft','pending_approval','approved','active','retired')),
  add column if not exists communicated_at timestamptz;

alter table public.cashback_items
  alter column user_id drop not null,
  add column if not exists membership_id uuid references public.memberships(membership_id) on delete restrict,
  add column if not exists package_id uuid references public.packages(package_id) on delete restrict,
  add column if not exists package_price_paise integer check (package_price_paise is null or package_price_paise >= 0),
  add column if not exists scheduled_sessions_count smallint not null default 0 check (scheduled_sessions_count >= 0),
  add column if not exists verified_sessions_count smallint not null default 0 check (verified_sessions_count >= 0),
  add column if not exists qualifying_sessions_count smallint not null default 0 check (qualifying_sessions_count >= 0),
  add column if not exists calculation_status text not null default 'not_calculated'
    check (calculation_status in ('not_calculated','pending_verification','under_review','potentially_eligible','not_eligible','approved','rejected','on_hold','disputed')),
  add column if not exists approval_status text not null default 'not_reviewed'
    check (approval_status in ('not_reviewed','under_review','approved','rejected','on_hold','disputed')),
  add column if not exists provisional_amount_paise integer check (provisional_amount_paise is null or provisional_amount_paise >= 0),
  add column if not exists policy_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null;
create index if not exists cashback_items_membership_idx on public.cashback_items(membership_id, cashback_run_id);
create index if not exists cashback_items_status_idx on public.cashback_items(calculation_status, approval_status);

-- Cashback duration uses only closed, explicitly verified intervals, merged to avoid double counting.
create or replace view public.cashback_verified_interval_totals with (security_barrier=true) as
with ranges as (
  select ai.attendance_id,
    range_agg(tstzrange(greatest(ai.joined_at,s.starts_at),least(ai.left_at,s.ends_at),'[)'))
      filter(where ai.verified and ai.left_at is not null and ai.joined_at<s.ends_at and ai.left_at>s.starts_at) as merged
  from public.attendance_intervals ai join public.sessions s on s.session_id=ai.session_id
  group by ai.attendance_id
)
select attendance_id,coalesce((select sum(extract(epoch from upper(x.r)-lower(x.r)))::integer from unnest(ranges.merged) as x(r)),0) as verified_participation_seconds
from ranges;

-- Each line refers back to the authoritative Attendance and Session rows; no attendance is copied here.
create table if not exists public.cashback_calculation_items (
  calculation_item_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid not null references public.cashback_items(cashback_item_id) on delete restrict,
  attendance_id uuid references public.attendance(attendance_id) on delete restrict,
  session_id uuid references public.sessions(session_id) on delete restrict,
  qualification_status text not null check (qualification_status in ('qualifies','does_not_qualify','pending_verification','manual_review','excluded')),
  qualification_reason text not null,
  counted_duration_seconds integer check (counted_duration_seconds is null or counted_duration_seconds >= 0),
  created_at timestamptz not null default now(),
  unique(cashback_item_id, attendance_id)
);
create index if not exists cashback_calc_items_parent_idx on public.cashback_calculation_items(cashback_item_id);

create table if not exists public.cashback_reviews (
  review_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid not null references public.cashback_items(cashback_item_id) on delete restrict,
  decision text not null check (decision in ('started','approved','rejected','on_hold','adjusted')),
  amount_paise integer check (amount_paise is null or amount_paise >= 0),
  reason text,
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists cashback_reviews_item_time_idx on public.cashback_reviews(cashback_item_id,created_at desc);

create table if not exists public.cashback_disputes (
  dispute_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid not null references public.cashback_items(cashback_item_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  attendance_dispute_id uuid references public.attendance_disputes(dispute_id) on delete restrict,
  dispute_reason text not null check (length(btrim(dispute_reason))>0),
  submitted_at timestamptz not null default now(),
  dispute_deadline timestamptz,
  status text not null default 'open' check (status in ('open','in_review','resolved','rejected','closed')),
  assigned_to uuid references auth.users(id) on delete set null,
  resolution text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz
);
create index if not exists cashback_disputes_status_time_idx on public.cashback_disputes(status,submitted_at desc);

create unique index if not exists cashback_one_open_dispute_per_item_idx on public.cashback_disputes(cashback_item_id) where status in ('open','in_review');

create table if not exists public.cashback_adjustments (
  adjustment_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid not null references public.cashback_items(cashback_item_id) on delete restrict,
  adjustment_amount_paise integer not null,
  reason text not null check (length(btrim(reason))>0),
  adjusted_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now()
);

-- One payout instruction remains linked to the item; this child table preserves every retry attempt.
create table if not exists public.cashback_payout_attempts (
  payout_attempt_id uuid primary key default gen_random_uuid(),
  cashback_payout_id uuid not null references public.cashback_payouts(cashback_payout_id) on delete restrict,
  attempt_number integer not null check (attempt_number>0),
  status text not null check (status in ('pending','failed','paid')),
  amount_paise integer not null check (amount_paise>=0),
  payout_method text,
  transaction_reference text,
  failure_reason text,
  processed_by uuid references auth.users(id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique(cashback_payout_id,attempt_number),
  check (status<>'paid' or nullif(btrim(coalesce(transaction_reference,'')),'') is not null)
);
create unique index if not exists cashback_one_successful_attempt_idx on public.cashback_payout_attempts(cashback_payout_id) where status='paid';

create table if not exists public.cashback_activity_logs (
  activity_id uuid primary key default gen_random_uuid(),
  cashback_item_id uuid references public.cashback_items(cashback_item_id) on delete restrict,
  cashback_run_id uuid references public.cashback_runs(cashback_run_id) on delete restrict,
  action text not null,
  performed_by uuid references auth.users(id) on delete set null,
  previous_value jsonb,
  new_value jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (cashback_item_id is not null or cashback_run_id is not null)
);
create index if not exists cashback_activity_item_time_idx on public.cashback_activity_logs(cashback_item_id,created_at desc);

-- A narrowly scoped read model avoids exposing participant contact or payout destination fields to Finance.
create or replace view public.cashback_finance_dashboard with (security_barrier=true) as
select ci.cashback_item_id,ci.participant_id,p.participant_code,p.full_name as participant_name,ci.membership_id,m.starts_on as membership_starts_on,m.ends_on as membership_ends_on,
  ci.package_code,r.calendar_month,ci.package_price_paise,ci.scheduled_sessions_count,ci.verified_sessions_count,ci.qualifying_sessions_count,
  ci.provisional_amount_paise,ci.refund_amount_paise,ci.calculation_status,ci.approval_status,ci.review_reason,
  cp.status as payout_status,cp.payment_date as payout_date,cp.transaction_reference
from public.cashback_items ci
join public.cashback_runs r on r.cashback_run_id=ci.cashback_run_id
left join public.participants p on p.participant_id=ci.participant_id
left join public.memberships m on m.membership_id=ci.membership_id
left join public.cashback_payouts cp on cp.cashback_item_id=ci.cashback_item_id
where public.is_finance_or_admin() or p.auth_user_id=(select auth.uid());
grant select on public.cashback_finance_dashboard to authenticated;
create or replace view public.cashback_finance_memberships with (security_barrier=true) as
select p.participant_id,p.participant_code,p.full_name as participant_name,m.membership_id,m.package_id,pk.code as package_code,m.starts_on,m.ends_on,m.status as membership_status,m.price_paise_snapshot,m.legacy_snapshot_unverified
from public.memberships m join public.participants p on p.participant_id=m.participant_id join public.packages pk on pk.package_id=m.package_id
where pk.code in ('habit_8_day','habit_12_day','habit_24_day')
 and (public.is_finance_or_admin() or p.auth_user_id=(select auth.uid()));
grant select on public.cashback_finance_memberships to authenticated;

-- Clarifications supplied by Udukku are seeded for configuration review only; no effective date or activation.
insert into public.cashback_policy_versions(version_name,source_document,effective_from,rules,published,automatic_calculation_enabled,lifecycle_status)
values('UMR clarified cashback tiers — draft','Udukku-approved clarifications; source brochure interpretation pending formal approval',null,
  '{"currency":"INR","calculation_base":"full_monthly_package_price","minimum_attendance":"package_specific","session_validity":{"minimum_participation_seconds":2400,"camera_on_required":true,"camera_join_leave_is_not_evidence":true,"unavailable_camera":"pending_verification"},"eligible_session_types":["regular_practice"],"membership_exceptions":"manual_review","partial_month":"manual_review","package_change_during_month":"manual_review","legacy_notes":{"habit_8_day_rupees_500":"manual_review_only; not additive or overriding"},"packages":{"habit_8_day":{"code":"habit_8_day","price_paise":79900,"bands":[[0,4,0],[5,6,50],[7,8,90]]},"habit_12_day":{"code":"habit_12_day","price_paise":99900,"bands":[[0,6,0],[7,10,50],[11,12,90]]},"habit_24_day":{"code":"habit_24_day","price_paise":189900,"bands":[[0,12,0],[14,20,50],[21,24,90]],"manual_review_counts":[13]}}}'::jsonb,false,false,'draft')
on conflict(version_name) do nothing;

-- An administrator must record formal approval and prior member communication. Effective date is
-- always the first day of the following calendar month. This never retroactively activates a rule.
create or replace function public.approve_cashback_policy(_policy_version_id uuid,_communicated_at timestamptz)
returns date language plpgsql security definer set search_path = '' as $$
declare v_policy public.cashback_policy_versions%rowtype; v_effective date;
begin
  if not public.is_admin() then raise exception 'Administrator approval required.' using errcode='42501'; end if;
  if _communicated_at is null or _communicated_at>now() then raise exception 'Record a completed member communication before approval.' using errcode='22023'; end if;
  select * into v_policy from public.cashback_policy_versions where policy_version_id=_policy_version_id for update;
  if not found or v_policy.published or v_policy.lifecycle_status not in ('draft','pending_approval') then raise exception 'Only an unpublished draft policy can be approved.' using errcode='23514'; end if;
  v_effective:=(date_trunc('month',greatest(now(),_communicated_at) at time zone 'Asia/Kolkata')+interval '1 month')::date;
  update public.cashback_policy_versions set published=true,lifecycle_status='approved',approved_by=auth.uid(),approved_at=now(),communicated_at=_communicated_at,effective_from=v_effective,automatic_calculation_enabled=false where policy_version_id=_policy_version_id;
  insert into public.audit_logs(actor_user_id,action,table_name,record_id,after_data,reason) values(auth.uid(),'policy_approved','cashback_policy_versions',_policy_version_id,jsonb_build_object('effective_from',v_effective,'communicated_at',_communicated_at),'Formal approval and communication recorded.');
  return v_effective;
end;
$$;
revoke all on function public.approve_cashback_policy(uuid,timestamptz) from public,anon;
grant execute on function public.approve_cashback_policy(uuid,timestamptz) to authenticated;

-- Generate an auditable provisional monthly calculation only after an admin manually requests it.
-- No membership proration, package-change inference, disputed attendance, or camera inference is performed.
create or replace function public.calculate_cashback_month(_calendar_month date,_policy_version_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_policy public.cashback_policy_versions%rowtype; v_run uuid; v_month_start date; v_month_end date;
  v_person record; v_membership public.memberships%rowtype; v_membership_count integer; v_package_code text;
  v_rule jsonb; v_band jsonb; v_percentage integer; v_price integer; v_scheduled integer; v_verified integer; v_qualifying integer; v_pending integer;
  v_amount integer; v_calc_status text; v_review_reason text; v_days_full boolean; v_has_pause boolean; v_has_cancel boolean; v_has_dispute boolean;
  v_legacy boolean; v_status public.cashback_run_status; v_user uuid; v_item uuid;
begin
  if not public.is_admin() then raise exception 'Only an administrator can generate a provisional Cashback run.' using errcode='42501'; end if;
  if _calendar_month is null or extract(day from _calendar_month)<>1 then raise exception 'Choose the first day of a calendar month.' using errcode='22023'; end if;
  v_month_start:=_calendar_month; v_month_end:=(v_month_start+interval '1 month')::date-1;
  if v_month_end>=date_trunc('month',current_date)::date then raise exception 'Wait until the calendar month has ended before calculating it.' using errcode='23514'; end if;
  select * into v_policy from public.cashback_policy_versions where policy_version_id=_policy_version_id for share;
  if not found or v_policy.lifecycle_status<>'approved' or not v_policy.published or v_policy.automatic_calculation_enabled or v_policy.approved_by is null or v_policy.communicated_at is null or v_policy.effective_from>v_month_start or (v_policy.effective_to is not null and v_policy.effective_to<v_month_end) then
    raise exception 'No manually enabled, approved, communicated, effective policy applies to this month.' using errcode='23514';
  end if;
  insert into public.cashback_runs(calendar_month,policy_version_id,status,calculated_by,calculated_at)
  values(v_month_start,_policy_version_id,'draft',auth.uid(),now())
  on conflict(calendar_month,policy_version_id) do nothing returning cashback_run_id into v_run;
  if v_run is null then select cashback_run_id into v_run from public.cashback_runs where calendar_month=v_month_start and policy_version_id=_policy_version_id; return v_run; end if;
  insert into public.cashback_activity_logs(cashback_run_id,action,performed_by,details) values(v_run,'calculation_run_created',auth.uid(),jsonb_build_object('calendar_month',v_month_start,'policy_version_id',_policy_version_id));

  for v_person in select p.participant_id,p.auth_user_id from public.participants p where exists(select 1 from public.memberships m join public.packages pk on pk.package_id=m.package_id where m.participant_id=p.participant_id and pk.code in ('habit_8_day','habit_12_day','habit_24_day') and m.starts_on<=v_month_end and (m.ends_on is null or m.ends_on>=v_month_start)) loop
    select count(*) into v_membership_count from public.memberships m join public.packages pk on pk.package_id=m.package_id where m.participant_id=v_person.participant_id and pk.code in ('habit_8_day','habit_12_day','habit_24_day') and m.starts_on<=v_month_end and (m.ends_on is null or m.ends_on>=v_month_start);
    select m.* into v_membership from public.memberships m join public.packages pk on pk.package_id=m.package_id where m.participant_id=v_person.participant_id and pk.code in ('habit_8_day','habit_12_day','habit_24_day') and m.starts_on<=v_month_end and (m.ends_on is null or m.ends_on>=v_month_start) order by m.starts_on desc limit 1;
    select pk.code into v_package_code from public.packages pk where pk.package_id=v_membership.package_id;
    v_rule:=v_policy.rules->'packages'->v_package_code;
    if v_rule is null then continue; end if;
    select count(*) into v_scheduled from public.session_participants sp join public.sessions s on s.session_id=sp.session_id join public.batches b on b.batch_id=s.batch_id
      where sp.participant_id=v_person.participant_id and sp.roster_status in ('expected','completed') and s.session_type='regular_practice' and s.status not in ('cancelled','rescheduled')
      and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_month_start and v_month_end
      and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_membership.starts_on and coalesce(v_membership.ends_on,'infinity'::date);
    select count(*) filter(where a.verification_status='verified'),count(*) filter(where a.verification_status='verified' and a.attendance_detail_status in ('present','late','left_early') and a.cashback_qualification_status='qualifies' and a.camera_verification_status='verified' and coalesce(a.verified_video_seconds,0)>=2400 and coalesce(t.verified_participation_seconds,0)>=2400),
      count(*) filter(where a.attendance_id is null or a.verification_status is distinct from 'verified' or (a.attendance_detail_status in ('present','late','left_early') and (a.camera_verification_status is distinct from 'verified' or coalesce(a.verified_video_seconds,0)<2400 or coalesce(t.verified_participation_seconds,0)<2400)))
      into v_verified,v_qualifying,v_pending
      from public.session_participants sp join public.sessions s on s.session_id=sp.session_id join public.batches b on b.batch_id=s.batch_id
      left join public.attendance a on a.session_id=s.session_id and a.participant_id=sp.participant_id and a.membership_id=v_membership.membership_id
      left join public.cashback_verified_interval_totals t on t.attendance_id=a.attendance_id
      where sp.participant_id=v_person.participant_id and sp.roster_status in ('expected','completed') and s.session_type='regular_practice' and s.status not in ('cancelled','rescheduled')
      and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_month_start and v_month_end
      and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_membership.starts_on and coalesce(v_membership.ends_on,'infinity'::date);
    v_verified:=coalesce(v_verified,0);v_qualifying:=coalesce(v_qualifying,0);v_pending:=coalesce(v_pending,0);
    v_days_full:=v_membership.starts_on<=v_month_start and (v_membership.ends_on is null or v_membership.ends_on>=v_month_end);
    select exists(select 1 from public.membership_pauses mp where mp.membership_id=v_membership.membership_id and mp.pause_start<=v_month_end and (coalesce(mp.actual_resume,mp.expected_resume,'infinity'::date)>=v_month_start)) into v_has_pause;
    select exists(select 1 from public.membership_cancellations mc where mc.membership_id=v_membership.membership_id and mc.effective_date between v_month_start and v_month_end) into v_has_cancel;
    select exists(select 1 from public.attendance_disputes ad join public.attendance a on a.attendance_id=ad.attendance_id join public.sessions s on s.session_id=a.session_id where a.participant_id=v_person.participant_id and s.starts_at::date between v_month_start and v_month_end and ad.dispute_status in ('open','in_review')) into v_has_dispute;
    v_price:=v_membership.price_paise_snapshot;v_legacy:=v_membership.legacy_snapshot_unverified;
    v_review_reason:=null;v_amount:=null;v_percentage:=null;v_calc_status:='potentially_eligible';
    if v_membership_count<>1 then v_calc_status:='on_hold';v_review_reason:='Multiple cashback memberships overlap this calendar month; review package change.';
    elsif not v_days_full then v_calc_status:='on_hold';v_review_reason:='Partial-month membership requires manual review.';
    elsif v_has_pause or v_has_cancel then v_calc_status:='on_hold';v_review_reason:='Pause or cancellation overlaps the month; apply an approved exception decision.';
    elsif v_legacy or v_price is null or v_price<>(v_rule->>'price_paise')::integer then v_calc_status:='on_hold';v_review_reason:='Membership price snapshot is missing, unverified, discounted, or differs from the published package price.';
    elsif v_has_dispute then v_calc_status:='disputed';v_review_reason:='An attendance dispute remains unresolved.';
    elsif v_scheduled=0 then v_calc_status:='on_hold';v_review_reason:='No eligible regular practice session assignments were found for this month.';
    elsif exists(select 1 from public.attendance_monthly_summaries ams where ams.participant_id=v_person.participant_id and ams.calendar_month=v_month_start and (ams.shared_at is null or ams.dispute_deadline is null or ams.dispute_deadline>now())) or not exists(select 1 from public.attendance_monthly_summaries ams where ams.participant_id=v_person.participant_id and ams.calendar_month=v_month_start) then v_calc_status:='on_hold';v_review_reason:='Monthly attendance summary or 48-hour dispute window is incomplete.';
    elsif v_pending>0 then v_calc_status:='pending_verification';v_review_reason:='Attendance or verified camera-on evidence is incomplete; Zoom join/leave duration alone is insufficient.';
    else
      if v_package_code='habit_24_day' and v_qualifying=13 then v_calc_status:='on_hold';v_review_reason:='Habit 24-Day attendance of 13 requires manual review; no percentage or amount is assigned.';
      else
        for v_band in select value from jsonb_array_elements(v_rule->'bands') loop
          if v_qualifying between (v_band->>0)::integer and (v_band->>1)::integer then v_percentage:=(v_band->>2)::integer;exit;end if;
        end loop;
        if v_percentage is null then v_calc_status:='on_hold';v_review_reason:='Attendance count is outside configured bands; administrator decision required.';
        else v_amount:=round(v_price*v_percentage/100.0)::integer;if v_package_code='habit_8_day' and v_percentage>0 then v_calc_status:='under_review';v_review_reason:='Potential tier amount uses the approved bands; unresolved ₹500 legacy note requires manual review and is not added.';elsif v_percentage=0 then v_calc_status:='not_eligible';else v_calc_status:='potentially_eligible';end if;end if;
      end if;
    end if;
    v_user:=v_person.auth_user_id;
    insert into public.cashback_items(cashback_run_id,user_id,participant_id,membership_id,package_id,package_code,valid_attendance_count,refund_percentage,refund_amount_paise,review_required,review_reason,package_price_paise,scheduled_sessions_count,verified_sessions_count,qualifying_sessions_count,calculation_status,approval_status,provisional_amount_paise,policy_snapshot)
    values(v_run,v_user,v_person.participant_id,v_membership.membership_id,v_membership.package_id,v_package_code,v_qualifying,v_percentage,case when v_calc_status='not_eligible' then 0 else null end,(v_calc_status<>'not_eligible'),v_review_reason,v_price,v_scheduled,v_verified,v_qualifying,v_calc_status,'not_reviewed',case when v_calc_status in ('potentially_eligible','under_review') then v_amount else null end,v_policy.rules)
    on conflict(cashback_run_id,user_id) do nothing returning cashback_item_id into v_item;
    if v_item is not null then
      insert into public.cashback_calculation_items(cashback_item_id,attendance_id,session_id,qualification_status,qualification_reason,counted_duration_seconds)
      select v_item,a.attendance_id,s.session_id,
        case when s.status in ('cancelled','rescheduled') or s.session_type<>'regular_practice' then 'excluded'
             when a.attendance_id is null or a.verification_status is distinct from 'verified' then 'pending_verification'
             when a.attendance_detail_status='absent' or a.cashback_qualification_status='does_not_qualify' then 'does_not_qualify'
             when a.cashback_qualification_status='needs_review' then 'manual_review'
             when a.attendance_detail_status not in ('present','late','left_early') then 'pending_verification'
             when a.camera_verification_status='verified' and coalesce(a.verified_video_seconds,0)>=2400 and coalesce(t.verified_participation_seconds,0)>=2400 and a.cashback_qualification_status='qualifies' then 'qualifies'
             else 'pending_verification' end,
        case when s.status in ('cancelled','rescheduled') then 'Cancelled/rescheduled session is excluded, not an absence.'
             when s.session_type<>'regular_practice' then 'Non-regular practice session is excluded by policy.'
             when a.attendance_id is null then 'Attendance record is missing.'
             when a.verification_status is distinct from 'verified' then 'Attendance has not been verified.'
             when a.attendance_detail_status='absent' or a.cashback_qualification_status='does_not_qualify' then 'Attendance record does not qualify.'
             when a.camera_verification_status is distinct from 'verified' or coalesce(a.verified_video_seconds,0)<2400 then 'At least 40 verified camera-on minutes are not recorded.'
             when coalesce(t.verified_participation_seconds,0)<2400 then 'At least 40 minutes of verified joined intervals are not recorded.'
             else 'Qualifying evidence is verified.' end,
        t.verified_participation_seconds
      from public.session_participants sp join public.sessions s on s.session_id=sp.session_id join public.batches b on b.batch_id=s.batch_id
      left join public.attendance a on a.session_id=s.session_id and a.participant_id=sp.participant_id and a.membership_id=v_membership.membership_id
      left join public.cashback_verified_interval_totals t on t.attendance_id=a.attendance_id
      where sp.participant_id=v_person.participant_id and sp.roster_status in ('expected','completed')
        and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_month_start and v_month_end
        and (s.starts_at at time zone coalesce(b.timezone,'Asia/Kolkata'))::date between v_membership.starts_on and coalesce(v_membership.ends_on,'infinity'::date);
      insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,details) values(v_item,'provisional_calculation_created',auth.uid(),jsonb_build_object('status',v_calc_status,'reason',v_review_reason,'qualifying_sessions',v_qualifying));
    end if;
    v_run:= (select cashback_run_id from public.cashback_runs where calendar_month=v_month_start and policy_version_id=_policy_version_id);
  end loop;
  update public.cashback_runs set status='under_verification',calculated_at=now() where cashback_run_id=v_run and exists(select 1 from public.cashback_items ci where ci.cashback_run_id=v_run and ci.calculation_status in ('pending_verification','on_hold','disputed','under_review'));
  update public.cashback_runs set status='calculated',calculated_at=now() where cashback_run_id=v_run and status='draft';
  return v_run;
end;
$$;
revoke all on function public.calculate_cashback_month(date,uuid) from public,anon;
grant execute on function public.calculate_cashback_month(date,uuid) to authenticated;

create or replace function public.submit_cashback_dispute(_cashback_item_id uuid,_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_item public.cashback_items%rowtype;v_month date;v_participant uuid;v_deadline timestamptz;v_shared timestamptz;
begin
  if nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'Enter a reason for the dispute.' using errcode='22023';end if;
  select * into v_item from public.cashback_items where cashback_item_id=_cashback_item_id for update;
  if not found then raise exception 'Cashback calculation not found.' using errcode='P0002';end if;
  select calendar_month into v_month from public.cashback_runs where cashback_run_id=v_item.cashback_run_id;
  select participant_id into v_participant from public.participants where auth_user_id=auth.uid();
  if v_participant is null or v_participant is distinct from v_item.participant_id then raise exception 'You can only dispute your own Cashback record.' using errcode='42501';end if;
  select shared_at,dispute_deadline into v_shared,v_deadline from public.attendance_monthly_summaries where participant_id=v_participant and calendar_month=v_month;
  if v_shared is null or v_deadline is null or now()>v_deadline then raise exception 'The recorded 48-hour dispute window is not open.' using errcode='23514';end if;
  insert into public.cashback_disputes(cashback_item_id,participant_id,dispute_reason,dispute_deadline) values(_cashback_item_id,v_participant,btrim(_reason),v_deadline);
  if v_item.approval_status not in ('approved','rejected') then update public.cashback_items set calculation_status='disputed',approval_status='disputed',review_required=true,review_reason='Participant dispute received; review required.' where cashback_item_id=_cashback_item_id;end if;
  insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,previous_value,new_value,details) values(_cashback_item_id,'dispute_submitted',auth.uid(),to_jsonb(v_item),jsonb_build_object('status','disputed'),jsonb_build_object('reason',_reason,'deadline',v_deadline));
  return true;
end;
$$;
revoke all on function public.submit_cashback_dispute(uuid,text) from public,anon;
grant execute on function public.submit_cashback_dispute(uuid,text) to authenticated;

create or replace function public.review_cashback_item(_cashback_item_id uuid,_decision text,_amount_paise integer default null,_reason text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_item public.cashback_items%rowtype; v_actor uuid:=auth.uid(); v_payout_id uuid;
begin
  if not public.is_admin() then raise exception 'Only an administrator can approve or reject Cashback.' using errcode='42501'; end if;
  if _decision not in ('approved','rejected','on_hold') then raise exception 'Choose approve, reject, or hold.' using errcode='22023'; end if;
  if _decision in ('rejected','on_hold') and nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'A reason is required.' using errcode='22023'; end if;
  if _decision='approved' and (_amount_paise is null or _amount_paise<0) then raise exception 'Enter a non-negative approved amount.' using errcode='22023'; end if;
  select * into v_item from public.cashback_items where cashback_item_id=_cashback_item_id for update;
  if not found then raise exception 'Cashback calculation not found.' using errcode='P0002'; end if;
  if v_item.approval_status in ('approved','rejected') then raise exception 'This decision is final; use an audited adjustment instead.' using errcode='23514'; end if;
  if v_item.calculation_status='pending_verification' or v_item.calculation_status='disputed' then raise exception 'Resolve attendance verification or disputes before deciding.' using errcode='23514'; end if;
  if exists(select 1 from public.cashback_disputes d where d.cashback_item_id=_cashback_item_id and d.status in ('open','in_review')) then raise exception 'Resolve the open Cashback dispute first.' using errcode='23514'; end if;
  if _decision='approved' and _amount_paise<>coalesce(v_item.provisional_amount_paise,0) and nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'Explain any difference from the provisional amount.' using errcode='22023'; end if;
  update public.cashback_items set approval_status=_decision,calculation_status=case when _decision='approved' then 'approved' when _decision='rejected' then 'rejected' else 'on_hold' end,
    refund_amount_paise=case when _decision='approved' then _amount_paise else refund_amount_paise end,reviewed_by=v_actor,reviewed_at=now(),review_required=false,review_reason=coalesce(nullif(btrim(_reason),''),review_reason)
    where cashback_item_id=_cashback_item_id;
  insert into public.cashback_reviews(cashback_item_id,decision,amount_paise,reason,reviewed_by) values(_cashback_item_id,_decision,_amount_paise,nullif(btrim(coalesce(_reason,'')),''),v_actor);
  insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,previous_value,new_value,details) values(_cashback_item_id,'calculation_'||_decision,v_actor,to_jsonb(v_item),jsonb_build_object('approval_status',_decision,'amount_paise',_amount_paise),jsonb_build_object('reason',_reason));
  if _decision='approved' then
    insert into public.cashback_payouts(cashback_item_id,status,amount_paise) values(_cashback_item_id,'pending',_amount_paise)
      on conflict(cashback_item_id) do nothing returning cashback_payout_id into v_payout_id;
    if v_payout_id is not null then insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,details) values(_cashback_item_id,'payout_ready',v_actor,jsonb_build_object('payout_id',v_payout_id,'amount_paise',_amount_paise));end if;
  end if;
  return true;
end;
$$;
revoke all on function public.review_cashback_item(uuid,text,integer,text) from public,anon;
grant execute on function public.review_cashback_item(uuid,text,integer,text) to authenticated;

create or replace function public.record_cashback_payout_attempt(_cashback_item_id uuid,_status text,_amount_paise integer,_method text,_reference text,_failure_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_payout public.cashback_payouts%rowtype;v_attempt integer;v_participant uuid;v_auth_user uuid;v_new uuid;
begin
  if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501'; end if;
  if _status not in ('failed','paid') or _amount_paise<0 then raise exception 'Invalid payout status or amount.' using errcode='22023'; end if;
  if _status='paid' and nullif(btrim(coalesce(_reference,'')),'') is null then raise exception 'A transaction reference is required for a successful payout.' using errcode='22023'; end if;
  select cp.* into v_payout from public.cashback_payouts cp join public.cashback_items ci on ci.cashback_item_id=cp.cashback_item_id where cp.cashback_item_id=_cashback_item_id and ci.approval_status='approved' for update;
  if not found then raise exception 'Approved Cashback payout instruction not found.' using errcode='P0002'; end if;
  if exists(select 1 from public.cashback_payout_attempts where cashback_payout_id=v_payout.cashback_payout_id and status='paid') then raise exception 'A successful payout already exists for this calculation.' using errcode='23505'; end if;
  if exists(select 1 from public.cashback_disputes where cashback_item_id=_cashback_item_id and status in ('open','in_review')) then raise exception 'Resolve the open dispute before paying.' using errcode='23514'; end if;
  if _amount_paise<>v_payout.amount_paise then raise exception 'Transfer amount must match the approved payout amount.' using errcode='23514'; end if;
  select coalesce(max(attempt_number),0)+1 into v_attempt from public.cashback_payout_attempts where cashback_payout_id=v_payout.cashback_payout_id;
  insert into public.cashback_payout_attempts(cashback_payout_id,attempt_number,status,amount_paise,payout_method,transaction_reference,failure_reason,processed_by,processed_at)
   values(v_payout.cashback_payout_id,v_attempt,_status,_amount_paise,_method,nullif(btrim(coalesce(_reference,'')),''),nullif(btrim(coalesce(_failure_reason,'')),''),auth.uid(),now()) returning payout_attempt_id into v_new;
  update public.cashback_payouts set status=case when _status='paid' then 'paid' else 'pending' end,payment_date=case when _status='paid' then current_date else payment_date end,transaction_reference=case when _status='paid' then _reference else transaction_reference end,processed_by=auth.uid() where cashback_payout_id=v_payout.cashback_payout_id;
  select ci.participant_id,p.auth_user_id into v_participant,v_auth_user from public.cashback_items ci join public.participants p on p.participant_id=ci.participant_id where ci.cashback_item_id=_cashback_item_id;
  insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,details) values(_cashback_item_id,case when _status='paid' then 'payout_paid' else 'payout_failed' end,auth.uid(),jsonb_build_object('attempt_id',v_new,'amount_paise',_amount_paise,'reference',_reference,'reason',_failure_reason));
  if _status='paid' and v_auth_user is not null then insert into public.notifications(user_id,title,body,category) values(v_auth_user,'Cashback paid','Your approved Cashback transfer has been recorded as paid.','cashback');end if;
  return v_new;
end;
$$;
revoke all on function public.record_cashback_payout_attempt(uuid,text,integer,text,text,text) from public,anon;
grant execute on function public.record_cashback_payout_attempt(uuid,text,integer,text,text,text) to authenticated;

create policy cashback_items_read_participant on public.cashback_items for select to authenticated using (
 participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid()))
);
create policy cashback_runs_read_participant on public.cashback_runs for select to authenticated using (
 exists(select 1 from public.cashback_items ci where ci.cashback_run_id=cashback_runs.cashback_run_id and ci.participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);
create policy cashback_payouts_read_participant on public.cashback_payouts for select to authenticated using (
 exists(select 1 from public.cashback_items ci where ci.cashback_item_id=cashback_payouts.cashback_item_id and ci.participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);

-- Sensitive writes are backend/RPC-only. Finance/admin can read; members only their own calculations/payouts.
alter table public.cashback_calculation_items enable row level security;
alter table public.cashback_reviews enable row level security;
alter table public.cashback_disputes enable row level security;
alter table public.cashback_adjustments enable row level security;
alter table public.cashback_payout_attempts enable row level security;
alter table public.cashback_activity_logs enable row level security;
revoke all on public.cashback_calculation_items,public.cashback_reviews,public.cashback_disputes,public.cashback_adjustments,public.cashback_payout_attempts,public.cashback_activity_logs from anon,authenticated;
grant select on public.cashback_calculation_items,public.cashback_reviews,public.cashback_disputes,public.cashback_adjustments,public.cashback_payout_attempts,public.cashback_activity_logs to authenticated;
revoke select on public.cashback_items from authenticated;
grant select(cashback_item_id,cashback_run_id,participant_id,package_code,valid_attendance_count,refund_percentage,refund_amount_paise,review_required,created_at,membership_id,package_id,package_price_paise,scheduled_sessions_count,verified_sessions_count,qualifying_sessions_count,calculation_status,approval_status,provisional_amount_paise) on public.cashback_items to authenticated;
revoke update on public.cashback_items from authenticated;
grant select on public.cashback_policy_versions,public.cashback_runs,public.cashback_payouts to authenticated;

create policy cashback_calc_items_read_scoped on public.cashback_calculation_items for select to authenticated using (
 public.is_finance_or_admin() or exists(select 1 from public.cashback_items ci where ci.cashback_item_id=cashback_calculation_items.cashback_item_id and ci.participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);
create policy cashback_reviews_read_finance_admin on public.cashback_reviews for select to authenticated using (public.is_finance_or_admin());
create policy cashback_disputes_read_scoped on public.cashback_disputes for select to authenticated using (public.is_finance_or_admin() or participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));
create policy cashback_adjustments_read_finance_admin on public.cashback_adjustments for select to authenticated using (public.is_finance_or_admin());
create policy cashback_payout_attempts_read_scoped on public.cashback_payout_attempts for select to authenticated using (
 public.is_finance_or_admin() or exists(select 1 from public.cashback_payouts cp join public.cashback_items ci on ci.cashback_item_id=cp.cashback_item_id where cp.cashback_payout_id=cashback_payout_attempts.cashback_payout_id and ci.participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);
create policy cashback_activity_read_scoped on public.cashback_activity_logs for select to authenticated using (
 public.is_finance_or_admin() or exists(select 1 from public.cashback_items ci where ci.cashback_item_id=cashback_activity_logs.cashback_item_id and ci.participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);

comment on column public.cashback_policy_versions.automatic_calculation_enabled is 'Must remain false until formal policy approval and member communication. The draft seed is inactive.';
comment on table public.cashback_calculation_items is 'Evidence references only; Attendance and Sessions remain the authoritative records.';
comment on table public.cashback_payout_attempts is 'Separate transfer attempts. A successful attempt requires a transaction reference and cannot be duplicated.';

create or replace function public.flag_cashback_after_attendance_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_item record;
begin
  if to_jsonb(old)-'updated_at' is not distinct from to_jsonb(new)-'updated_at' then return new;end if;
  for v_item in select ci.cashback_item_id,ci.approval_status from public.cashback_calculation_items li join public.cashback_items ci on ci.cashback_item_id=li.cashback_item_id where li.attendance_id=new.attendance_id loop
    if v_item.approval_status not in ('approved','rejected') then
      update public.cashback_items set calculation_status='on_hold',review_required=true,review_reason='Source Attendance changed after calculation; administrator review/recalculation required.' where cashback_item_id=v_item.cashback_item_id;
    else
      update public.cashback_items set review_required=true,review_reason='Source Attendance changed after approval; preserve the approved amount and review an adjustment.' where cashback_item_id=v_item.cashback_item_id;
    end if;
    insert into public.cashback_activity_logs(cashback_item_id,action,performed_by,previous_value,new_value,details)
      values(v_item.cashback_item_id,'source_attendance_changed',auth.uid(),to_jsonb(old),to_jsonb(new),jsonb_build_object('approved_record_preserved',v_item.approval_status='approved'));
  end loop;
  return new;
end;
$$;
revoke all on function public.flag_cashback_after_attendance_change() from public,anon,authenticated;
create trigger attendance_changes_flag_cashback after update on public.attendance for each row execute function public.flag_cashback_after_attendance_change();

-- Manual Attendance review can verify closed meeting intervals and facilitator-observed camera evidence.
-- Provider join/leave events are never automatically treated as camera-on proof.
create table if not exists public.attendance_evidence_reviews (
  evidence_review_id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(attendance_id) on delete restrict,
  decision text not null check (decision in ('verified','pending_verification','does_not_qualify')),
  camera_seconds integer check (camera_seconds is null or camera_seconds>=0),
  intervals_verified boolean not null default false,
  reason text not null check (length(btrim(reason))>0),
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists attendance_evidence_reviews_record_idx on public.attendance_evidence_reviews(attendance_id,created_at desc);
alter table public.attendance_evidence_reviews enable row level security;
revoke all on public.attendance_evidence_reviews from anon,authenticated;
grant select on public.attendance_evidence_reviews to authenticated;
create policy attendance_evidence_reviews_read_scoped on public.attendance_evidence_reviews for select to authenticated using (
  public.is_admin() or exists(select 1 from public.attendance a where a.attendance_id=attendance_evidence_reviews.attendance_id and public.can_access_session(a.session_id))
);

create or replace function public.review_attendance_evidence(_attendance_id uuid,_decision text,_camera_seconds integer,_verify_intervals boolean,_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_a public.attendance%rowtype;v_s public.sessions%rowtype;v_interval_seconds integer;v_open_intervals integer;
begin
  if _decision not in ('verified','pending_verification','does_not_qualify') or nullif(btrim(coalesce(_reason,'')),'') is null then raise exception 'Choose an evidence decision and provide a reason.' using errcode='22023'; end if;
  select * into v_a from public.attendance where attendance_id=_attendance_id for update;if not found then raise exception 'Attendance record not found.' using errcode='P0002';end if;
  select * into v_s from public.sessions where session_id=v_a.session_id;
  if not public.is_admin() and (not public.has_role('facilitator'::public.app_role) or v_s.facilitator_user_id is distinct from auth.uid()) then raise exception 'Only the assigned facilitator or an administrator may review evidence.' using errcode='42501';end if;
  if v_a.verification_status<>'verified' or v_a.attendance_detail_status not in ('present','late','left_early') then raise exception 'Verify attendance status first.' using errcode='23514';end if;
  if _verify_intervals then
    select count(*) into v_open_intervals from public.attendance_intervals where attendance_id=_attendance_id and left_at is null;
    if v_open_intervals>0 then raise exception 'Resolve open join intervals before verifying the interval evidence.' using errcode='23514';end if;
    update public.attendance_intervals set verified=true where attendance_id=_attendance_id and left_at is not null;
  end if;
  select verified_participation_seconds into v_interval_seconds from public.cashback_verified_interval_totals where attendance_id=_attendance_id;
  v_interval_seconds:=coalesce(v_interval_seconds,0);
  if _decision='verified' and (_camera_seconds is null or _camera_seconds<2400 or v_interval_seconds<2400) then raise exception 'Verified evidence requires at least 40 camera-on minutes and 40 verified participation minutes.' using errcode='23514';end if;
  update public.attendance set camera_verification_status=case when _decision='pending_verification' then 'needs_review' else 'verified' end,
    verified_video_seconds=case when _decision='pending_verification' then null else _camera_seconds end,
    cashback_qualification_status=case when _decision='pending_verification' then 'pending_review' when _decision='does_not_qualify' then 'does_not_qualify' when v_s.session_type='regular_practice' and v_interval_seconds>=2400 and _camera_seconds>=2400 then 'qualifies' else 'needs_review' end,
    updated_by=auth.uid() where attendance_id=_attendance_id;
  insert into public.attendance_evidence_reviews(attendance_id,decision,camera_seconds,intervals_verified,reason,reviewed_by)
  values(_attendance_id,_decision,_camera_seconds,_verify_intervals,_reason,auth.uid());
  return true;
end;
$$;
revoke all on function public.review_attendance_evidence(uuid,text,integer,boolean,text) from public,anon;
grant execute on function public.review_attendance_evidence(uuid,text,integer,boolean,text) to authenticated;
