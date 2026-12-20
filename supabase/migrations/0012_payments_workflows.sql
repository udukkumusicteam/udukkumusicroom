-- Payment workflow additions. Reuse existing canonical invoices, payments, refunds and adjustments.
alter table public.invoices
 add column if not exists package_price_paise integer check(package_price_paise is null or package_price_paise>=0),
 add column if not exists discount_paise integer not null default 0 check(discount_paise>=0),
 add column if not exists discount_reason text,
 add column if not exists additional_charges_paise integer not null default 0 check(additional_charges_paise>=0),
 add column if not exists additional_charges_reason text,
 add column if not exists payment_instructions text,
 add column if not exists member_message text,
 add column if not exists viewed_at timestamptz;

create or replace function public.guard_issued_invoice_amounts() returns trigger language plpgsql set search_path='' as $$
begin
 if old.status<>'draft' and (new.participant_id is distinct from old.participant_id or new.membership_id is distinct from old.membership_id or new.total_amount_paise is distinct from old.total_amount_paise or new.tax_amount_paise is distinct from old.tax_amount_paise or new.final_payable_paise is distinct from old.final_payable_paise or new.invoice_date is distinct from old.invoice_date or new.package_price_paise is distinct from old.package_price_paise or new.discount_paise is distinct from old.discount_paise or new.discount_reason is distinct from old.discount_reason or new.additional_charges_paise is distinct from old.additional_charges_paise or new.additional_charges_reason is distinct from old.additional_charges_reason) then raise exception 'Issued invoice amounts and ownership are immutable; use an approved adjustment.' using errcode='23514';end if;return new;
end;$$;

create table if not exists public.payment_proof_submissions(
 submission_id uuid primary key default gen_random_uuid(),participant_id uuid not null references public.participants(participant_id) on delete restrict,
 invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,amount_paise integer not null check(amount_paise>0),
 payment_method text not null check(payment_method in ('upi','bank_transfer','cash','other')),paid_at date not null,transaction_reference text,proof_path text,
 status text not null default 'pending' check(status in ('pending','under_verification','more_info','rejected','verified')),
 rejection_reason text,information_request text,submitted_at timestamptz not null default now(),reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,payment_id uuid unique references public.payments(payment_id) on delete restrict,created_by uuid references auth.users(id) on delete set null,
 check(status<>'verified' or payment_id is not null));
create index if not exists payment_proofs_queue_idx on public.payment_proof_submissions(status,submitted_at desc);
create unique index if not exists payment_proof_reference_pending_unique on public.payment_proof_submissions(lower(transaction_reference)) where transaction_reference is not null and status in ('pending','under_verification','verified');

create table if not exists public.payment_receipts(
 receipt_id uuid primary key default gen_random_uuid(),receipt_number text not null unique,payment_id uuid not null unique references public.payments(payment_id) on delete restrict,
 invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,participant_id uuid not null references public.participants(participant_id) on delete restrict,
 amount_paise integer not null check(amount_paise>0),issued_at timestamptz not null default now(),issued_by uuid references auth.users(id) on delete set null);
create sequence if not exists public.payment_receipt_number_seq start 1;
create or replace function public.assign_payment_receipt_number() returns trigger language plpgsql set search_path='' as $$begin if new.receipt_number is null or btrim(new.receipt_number)='' then new.receipt_number:='UMR-RCP-'||lpad(nextval('public.payment_receipt_number_seq')::text,6,'0');end if;return new;end;$$;
create trigger payment_receipts_number before insert on public.payment_receipts for each row execute function public.assign_payment_receipt_number();

create table if not exists public.payment_invoice_events(
 event_id uuid primary key default gen_random_uuid(),invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,
 payment_id uuid references public.payments(payment_id) on delete restrict,submission_id uuid references public.payment_proof_submissions(submission_id) on delete restrict,
 event_type text not null,actor_user_id uuid references auth.users(id) on delete set null,details jsonb not null default '{}'::jsonb,created_at timestamptz not null default now());
create index if not exists payment_invoice_events_time_idx on public.payment_invoice_events(invoice_id,created_at);

create table if not exists public.payment_reminders(
 reminder_id uuid primary key default gen_random_uuid(),invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,
 participant_id uuid not null references public.participants(participant_id) on delete restrict,channel text not null check(channel in ('in_app','email','whatsapp')),
 template_key text not null,body text not null,delivery_status text not null default 'queued',sent_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default now());
create table if not exists public.payment_reminder_templates(template_key text primary key,body text not null,updated_by uuid references auth.users(id) on delete set null,updated_at timestamptz not null default now());
insert into public.payment_reminder_templates(template_key,body) values
('upcoming_due','Hi! Just a friendly reminder that your Udukku Music Room membership payment is due soon. You can view your invoice and payment details through your Member Portal.'),
('due_today','Hi! Your Udukku Music Room membership payment is due today. Please check your Member Portal for the invoice and payment instructions.'),
('overdue','Hi! Our records show that your Udukku Music Room membership payment is still pending. Please check your Member Portal or contact our team if you need any assistance.') on conflict(template_key) do nothing;

create table if not exists public.refund_requests(
 refund_request_id uuid primary key default gen_random_uuid(),participant_id uuid not null references public.participants(participant_id) on delete restrict,
 invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,payment_id uuid references public.payments(payment_id) on delete restrict,
 requested_amount_paise integer not null check(requested_amount_paise>0),reason text not null check(length(btrim(reason))>0),supporting_document_path text,
 status text not null default 'requested' check(status in ('requested','under_review','approved','rejected','processing','completed','more_info')),
 decision_reason text,requested_by uuid references auth.users(id) on delete set null,reviewed_by uuid references auth.users(id) on delete set null,
 reviewed_at timestamptz,refund_id uuid references public.refunds(refund_id) on delete restrict,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index if not exists refund_requests_queue_idx on public.refund_requests(status,created_at desc);

create table if not exists public.invoice_disputes(
 dispute_id uuid primary key default gen_random_uuid(),participant_id uuid not null references public.participants(participant_id) on delete restrict,
 invoice_id uuid not null references public.invoices(invoice_id) on delete restrict,reason text not null check(length(btrim(reason))>0),
 status text not null default 'open' check(status in ('open','resolved')),resolution text,created_by uuid references auth.users(id) on delete set null,
 resolved_by uuid references auth.users(id) on delete set null,resolved_at timestamptz,created_at timestamptz not null default now());
create unique index if not exists invoice_one_open_dispute_idx on public.invoice_disputes(invoice_id) where status='open';

alter table public.payment_proof_submissions enable row level security;alter table public.payment_receipts enable row level security;
alter table public.payment_invoice_events enable row level security;alter table public.payment_reminders enable row level security;
alter table public.payment_reminder_templates enable row level security;alter table public.refund_requests enable row level security;alter table public.invoice_disputes enable row level security;
revoke all on public.payment_proof_submissions,public.payment_receipts,public.payment_invoice_events,public.payment_reminders,public.payment_reminder_templates,public.refund_requests,public.invoice_disputes from anon,authenticated;
grant select on public.payment_proof_submissions,public.payment_receipts,public.payment_invoice_events,public.payment_reminders,public.refund_requests,public.invoice_disputes to authenticated;
grant select on public.payment_reminder_templates to authenticated;
create policy payment_proofs_scoped_read on public.payment_proof_submissions for select to authenticated using(public.is_finance_or_admin() or participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));
create policy payment_receipts_scoped_read on public.payment_receipts for select to authenticated using(public.is_finance_or_admin() or participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));
drop policy if exists payment_invoice_events_scoped_read on public.payment_invoice_events;
create policy payment_invoice_events_scoped_read on public.payment_invoice_events for select to authenticated using(public.is_finance_or_admin() or exists(select 1 from public.invoices i join public.participants p on p.participant_id=i.participant_id where i.invoice_id=payment_invoice_events.invoice_id and p.auth_user_id=(select auth.uid())));
create policy payment_reminders_scoped_read on public.payment_reminders for select to authenticated using(public.is_finance_or_admin() or participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));
create policy payment_templates_finance_read on public.payment_reminder_templates for select to authenticated using(public.is_finance_or_admin());
create policy refund_requests_scoped_read on public.refund_requests for select to authenticated using(public.is_finance_or_admin() or participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));
create policy invoice_disputes_scoped_read on public.invoice_disputes for select to authenticated using(public.is_finance_or_admin() or participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('payment-proofs','payment-proofs',false,10485760,array['image/jpeg','image/png','image/webp','application/pdf']) on conflict(id) do nothing;
create policy payment_proofs_private_insert on storage.objects for insert to authenticated with check(bucket_id='payment-proofs' and (storage.foldername(name))[1]=(select auth.uid())::text and exists(select 1 from public.invoices i join public.participants p on p.participant_id=i.participant_id where i.invoice_id=nullif((storage.foldername(name))[2],'')::uuid and p.auth_user_id=(select auth.uid())));
create policy payment_proofs_private_read on storage.objects for select to authenticated using(bucket_id='payment-proofs' and (public.is_finance_or_admin() or (storage.foldername(name))[1]=(select auth.uid())::text));

create or replace function public.create_member_invoice(_membership_id uuid,_due_date date,_discount_paise integer default 0,_discount_reason text default null,_additional_paise integer default 0,_additional_reason text default null,_instructions text default null,_member_message text default null,_send boolean default false) returns uuid language plpgsql security definer set search_path='' as $$
declare v_m public.memberships%rowtype;v_p public.participants%rowtype;v_pkg public.packages%rowtype;v_price integer;v_base integer;v_invoice uuid;v_actor uuid:=auth.uid();
begin
 if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501';end if;
 if _discount_paise>0 and not public.is_admin() then raise exception 'Only an administrator may approve invoice discounts.' using errcode='42501';end if;
 if _discount_paise<0 or _additional_paise<0 or (_discount_paise>0 and length(btrim(coalesce(_discount_reason,'')))=0) or (_additional_paise>0 and length(btrim(coalesce(_additional_reason,'')))=0) then raise exception 'Discounts and additional charges require valid amounts and reasons.' using errcode='22023';end if;
 select * into v_m from public.memberships where membership_id=_membership_id for update;if not found then raise exception 'Membership not found.' using errcode='P0002';end if;
 select * into v_p from public.participants where participant_id=v_m.participant_id;select * into v_pkg from public.packages where package_id=v_m.package_id;
 v_price:=coalesce(v_m.price_paise_snapshot,v_pkg.monthly_fee_paise);if v_price is null then raise exception 'Approved package price is not configured.' using errcode='23514';end if;
 if _discount_paise>v_price+_additional_paise then raise exception 'Discount cannot exceed invoice amount.' using errcode='23514';end if;v_base:=v_price+_additional_paise;
 insert into public.invoices(participant_id,membership_id,invoice_date,due_date,total_amount_paise,tax_amount_paise,final_payable_paise,status,created_by,package_price_paise,discount_paise,discount_reason,additional_charges_paise,additional_charges_reason,payment_instructions,member_message)
 values(v_p.participant_id,v_m.membership_id,current_date,_due_date,v_base,0,v_base,'draft',v_actor,v_price,_discount_paise,nullif(btrim(_discount_reason),''),_additional_paise,nullif(btrim(_additional_reason),''),nullif(btrim(_instructions),''),nullif(btrim(_member_message),'')) returning invoice_id into v_invoice;
 if _discount_paise>0 then insert into public.invoice_adjustments(invoice_id,participant_id,adjustment_kind,amount_paise,reason,status,created_by,approved_by,approved_at) values(v_invoice,v_p.participant_id,'credit',_discount_paise,btrim(_discount_reason),'approved',v_actor,v_actor,now());end if;
 if _send then update public.invoices set status='issued' where invoice_id=v_invoice;if v_p.auth_user_id is not null then insert into public.notifications(user_id,title,body,category) values(v_p.auth_user_id,'New membership invoice','Invoice is ready in your Member Portal.','payment');end if;end if;
 insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(v_invoice,case when _send then 'invoice_issued' else 'invoice_draft_created' end,v_actor,jsonb_build_object('membership_id',_membership_id,'package_price_paise',v_price,'discount_paise',_discount_paise,'additional_charges_paise',_additional_paise));return v_invoice;
end;$$;
revoke all on function public.create_member_invoice(uuid,date,integer,text,integer,text,text,text,boolean) from public,anon;grant execute on function public.create_member_invoice(uuid,date,integer,text,integer,text,text,text,boolean) to authenticated;

create or replace function public.mark_member_invoice_viewed(_invoice_id uuid) returns boolean language plpgsql security definer set search_path='' as $$begin update public.invoices i set viewed_at=coalesce(viewed_at,now()) where invoice_id=_invoice_id and status<>'draft' and exists(select 1 from public.participants p where p.participant_id=i.participant_id and p.auth_user_id=auth.uid());return found;end;$$;
revoke all on function public.mark_member_invoice_viewed(uuid) from public,anon;grant execute on function public.mark_member_invoice_viewed(uuid) to authenticated;

create or replace function public.submit_payment_proof(_invoice_id uuid,_amount_paise integer,_method text,_paid_at date,_reference text,_proof_path text) returns uuid language plpgsql security definer set search_path='' as $$
declare v_participant uuid;v_status text;v_balance bigint;v_id uuid;
begin
 if auth.uid() is null or _amount_paise<=0 or _method not in ('upi','bank_transfer','cash','other') then raise exception 'Payment proof details are invalid.' using errcode='22023';end if;
 perform 1 from public.invoices where invoice_id=_invoice_id for update;
 select i.participant_id,i.status,ib.amount_due_paise into v_participant,v_status,v_balance from public.invoices i join public.invoice_balances ib on ib.invoice_id=i.invoice_id where i.invoice_id=_invoice_id and exists(select 1 from public.participants p where p.participant_id=i.participant_id and p.auth_user_id=auth.uid());
 if not found or v_status not in ('issued','partially_paid','overdue') or v_balance<=0 then raise exception 'Invoice is not available for payment proof.' using errcode='42501';end if;
 select v_balance-coalesce(sum(amount_paise),0) into v_balance from public.payment_proof_submissions where invoice_id=_invoice_id and status in ('pending','under_verification','more_info');
 if _amount_paise>v_balance then raise exception 'Submitted amount exceeds available balance after pending proof.' using errcode='23514';end if;
 if _proof_path is not null and (split_part(_proof_path,'/',1)<>auth.uid()::text or not exists(select 1 from storage.objects where bucket_id='payment-proofs' and name=_proof_path)) then raise exception 'Secure proof attachment is invalid.' using errcode='42501';end if;
 insert into public.payment_proof_submissions(participant_id,invoice_id,amount_paise,payment_method,paid_at,transaction_reference,proof_path,created_by) values(v_participant,_invoice_id,_amount_paise,_method,_paid_at,nullif(btrim(_reference),''),nullif(btrim(_proof_path),''),auth.uid()) returning submission_id into v_id;
 insert into public.payment_invoice_events(invoice_id,submission_id,event_type,actor_user_id,details) values(_invoice_id,v_id,'payment_proof_submitted',auth.uid(),jsonb_build_object('amount_paise',_amount_paise,'method',_method));
 insert into public.notifications(user_id,title,body,category) select ur.user_id,'Payment proof awaiting review','A member submitted payment proof for verification.','payment' from public.user_roles ur where ur.role in ('finance','admin');return v_id;
end;$$;
revoke all on function public.submit_payment_proof(uuid,integer,text,date,text,text) from public,anon;grant execute on function public.submit_payment_proof(uuid,integer,text,date,text,text) to authenticated;

create or replace function public.review_payment_proof(_submission_id uuid,_decision text,_reason text default null) returns uuid language plpgsql security definer set search_path='' as $$
declare v_s public.payment_proof_submissions%rowtype;v_balance bigint;v_payment uuid;v_auth uuid;
begin
 if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501';end if;
 if _decision not in ('verify','reject','more_info') or (_decision in ('reject','more_info') and length(btrim(coalesce(_reason,'')))=0) then raise exception 'A reason or information request is required.' using errcode='22023';end if;
 select * into v_s from public.payment_proof_submissions where submission_id=_submission_id for update;if not found or v_s.status not in ('pending','under_verification','more_info') then raise exception 'Submission is no longer awaiting review.' using errcode='23514';end if;
 if _decision='verify' then
  perform 1 from public.invoices where invoice_id=v_s.invoice_id for update;select amount_due_paise into v_balance from public.invoice_balances where invoice_id=v_s.invoice_id;
  if v_s.amount_paise>v_balance then raise exception 'Invoice balance changed. Review the amount before confirming.' using errcode='23514';end if;
  insert into public.payments(participant_id,invoice_id,paid_at,amount_paise,payment_method,transaction_reference,status,recorded_by,confirmed_by,confirmed_at) values(v_s.participant_id,v_s.invoice_id,(v_s.paid_at::timestamp at time zone 'Asia/Kolkata'),v_s.amount_paise,v_s.payment_method,v_s.transaction_reference,'confirmed',v_s.created_by,auth.uid(),now()) returning payment_id into v_payment;
  update public.payment_proof_submissions set status='verified',reviewed_by=auth.uid(),reviewed_at=now(),payment_id=v_payment where submission_id=_submission_id;
  insert into public.payment_receipts(payment_id,invoice_id,participant_id,amount_paise,issued_by) values(v_payment,v_s.invoice_id,v_s.participant_id,v_s.amount_paise,auth.uid());
  insert into public.payment_invoice_events(invoice_id,payment_id,submission_id,event_type,actor_user_id,details) values(v_s.invoice_id,v_payment,_submission_id,'payment_verified_receipt_issued',auth.uid(),jsonb_build_object('amount_paise',v_s.amount_paise,'reference',v_s.transaction_reference));
 else update public.payment_proof_submissions set status=case when _decision='reject' then 'rejected' else 'more_info' end,rejection_reason=case when _decision='reject' then btrim(_reason) else null end,information_request=case when _decision='more_info' then btrim(_reason) else null end,reviewed_by=auth.uid(),reviewed_at=now() where submission_id=_submission_id;
  insert into public.payment_invoice_events(invoice_id,submission_id,event_type,actor_user_id,details) values(v_s.invoice_id,_submission_id,case when _decision='reject' then 'payment_proof_rejected' else 'payment_information_requested' end,auth.uid(),jsonb_build_object('reason',btrim(_reason)));
 end if;
 select auth_user_id into v_auth from public.participants where participant_id=v_s.participant_id;
 if v_auth is not null then insert into public.notifications(user_id,title,body,category) values(v_auth,case when _decision='verify' then 'Payment confirmed' when _decision='reject' then 'Payment proof needs correction' else 'More payment information requested' end,case when _decision='verify' then 'Your payment has been confirmed. Thank you!' else btrim(_reason) end,'payment');end if;return v_payment;
end;$$;
revoke all on function public.review_payment_proof(uuid,text,text) from public,anon;grant execute on function public.review_payment_proof(uuid,text,text) to authenticated;

create or replace function public.record_manual_invoice_payment(_invoice_id uuid,_amount_paise integer,_method text,_paid_at date,_reference text,_note text default null) returns uuid language plpgsql security definer set search_path='' as $$
declare v_participant uuid;v_balance bigint;v_payment uuid;v_auth uuid;v_invoice_status text;
begin
 if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501';end if;
 if _amount_paise<=0 or _method not in ('cash','upi','bank_transfer','other') or length(btrim(coalesce(_reference,'')))=0 then raise exception 'Record a valid amount, method, date and reference.' using errcode='22023';end if;
 select participant_id,status into v_participant,v_invoice_status from public.invoices where invoice_id=_invoice_id for update;if not found then raise exception 'Invoice not found.' using errcode='P0002';end if;
 if v_invoice_status not in ('issued','partially_paid','overdue') then raise exception 'Only issued invoices can receive a payment.' using errcode='23514';end if;
 select amount_due_paise into v_balance from public.invoice_balances where invoice_id=_invoice_id;if v_balance<=0 or _amount_paise>v_balance then raise exception 'Amount exceeds current invoice balance.' using errcode='23514';end if;
 insert into public.payments(participant_id,invoice_id,paid_at,amount_paise,payment_method,transaction_reference,status,recorded_by,confirmed_by,confirmed_at) values(v_participant,_invoice_id,_paid_at::timestamp at time zone 'Asia/Kolkata',_amount_paise,_method,btrim(_reference),'confirmed',auth.uid(),auth.uid(),now()) returning payment_id into v_payment;
 insert into public.payment_receipts(payment_id,invoice_id,participant_id,amount_paise,issued_by) values(v_payment,_invoice_id,v_participant,_amount_paise,auth.uid());
 insert into public.payment_invoice_events(invoice_id,payment_id,event_type,actor_user_id,details) values(_invoice_id,v_payment,'manual_payment_recorded_receipt_issued',auth.uid(),jsonb_build_object('amount_paise',_amount_paise,'method',_method,'reference',_reference));
 select auth_user_id into v_auth from public.participants where participant_id=v_participant;if v_auth is not null then insert into public.notifications(user_id,title,body,category) values(v_auth,'Payment confirmed','Your payment has been confirmed. Thank you!','payment');end if;return v_payment;
end;$$;
revoke all on function public.record_manual_invoice_payment(uuid,integer,text,date,text,text) from public,anon;grant execute on function public.record_manual_invoice_payment(uuid,integer,text,date,text,text) to authenticated;

create or replace function public.send_invoice_payment_reminder(_invoice_id uuid,_body text,_channel text default 'in_app') returns uuid language plpgsql security definer set search_path='' as $$
declare v_i public.invoices%rowtype;v_id uuid;v_auth uuid;
begin
 if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501';end if;
 if _channel not in ('in_app','email','whatsapp') or length(btrim(coalesce(_body,'')))=0 then raise exception 'Reminder details are invalid.' using errcode='22023';end if;
 select * into v_i from public.invoices where invoice_id=_invoice_id;if not found or v_i.status in ('paid','cancelled','refunded') then raise exception 'Invoice is not eligible for a reminder.' using errcode='23514';end if;
 if exists(select 1 from public.invoice_disputes where invoice_id=_invoice_id and status='open') or exists(select 1 from public.refund_requests where invoice_id=_invoice_id and status in ('under_review','more_info')) then raise exception 'Reminders are paused while a related query is being reviewed.' using errcode='23514';end if;
 insert into public.payment_reminders(invoice_id,participant_id,channel,template_key,body,delivery_status,sent_by) values(_invoice_id,v_i.participant_id,_channel,'manual',btrim(_body),case when _channel='in_app' then 'queued' else 'not_connected' end,auth.uid()) returning reminder_id into v_id;
 if _channel='in_app' then select auth_user_id into v_auth from public.participants where participant_id=v_i.participant_id;if v_auth is not null then insert into public.notifications(user_id,title,body,category) values(v_auth,'Payment reminder',btrim(_body),'payment');end if;end if;
 insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(_invoice_id,'payment_reminder_'||_channel,auth.uid(),jsonb_build_object('reminder_id',v_id));return v_id;
end;$$;
revoke all on function public.send_invoice_payment_reminder(uuid,text,text) from public,anon;grant execute on function public.send_invoice_payment_reminder(uuid,text,text) to authenticated;

create or replace function public.submit_refund_request(_invoice_id uuid,_payment_id uuid,_amount_paise integer,_reason text) returns uuid language plpgsql security definer set search_path='' as $$
declare v_participant uuid;v_paid bigint;v_refunded bigint;v_id uuid;
begin
 select p.participant_id into v_participant from public.invoices i join public.participants p on p.participant_id=i.participant_id where i.invoice_id=_invoice_id and (p.auth_user_id=auth.uid() or public.is_finance_or_admin());
 if v_participant is null or _amount_paise<=0 or length(btrim(coalesce(_reason,'')))=0 then raise exception 'Refund request details are invalid.' using errcode='22023';end if;
 select amount_paise into v_paid from public.payments where payment_id=_payment_id and invoice_id=_invoice_id and participant_id=v_participant and status='confirmed' for update;if not found then raise exception 'Select a confirmed transaction for this invoice.' using errcode='23514';end if;
 select coalesce(sum(amount_paise),0) into v_refunded from public.refunds where payment_id=_payment_id and status='confirmed';perform 1 from public.refund_requests where payment_id=_payment_id and status in ('requested','under_review','approved','processing','more_info') for update;if _amount_paise>v_paid-v_refunded-(select coalesce(sum(requested_amount_paise),0) from public.refund_requests where payment_id=_payment_id and status in ('requested','under_review','approved','processing','more_info')) then raise exception 'Requested refund exceeds unrefunded confirmed payment.' using errcode='23514';end if;
 insert into public.refund_requests(participant_id,invoice_id,payment_id,requested_amount_paise,reason,requested_by) values(v_participant,_invoice_id,_payment_id,_amount_paise,btrim(_reason),auth.uid()) returning refund_request_id into v_id;return v_id;
end;$$;
revoke all on function public.submit_refund_request(uuid,uuid,integer,text) from public,anon;grant execute on function public.submit_refund_request(uuid,uuid,integer,text) to authenticated;

create or replace function public.review_refund_request(_request_id uuid,_decision text,_reason text,_reference text default null) returns uuid language plpgsql security definer set search_path='' as $$
declare v_r public.refund_requests%rowtype;v_refund uuid;v_auth uuid;v_paid bigint;v_refunded bigint;
begin
 if not public.is_finance_or_admin() then raise exception 'Finance or administrator access required.' using errcode='42501';end if;
 if _decision not in ('approve','reject','processing','complete','more_info') or length(btrim(coalesce(_reason,'')))=0 then raise exception 'Choose a valid decision and provide a reason.' using errcode='22023';end if;
 select * into v_r from public.refund_requests where refund_request_id=_request_id for update;if not found then raise exception 'Refund request not found.' using errcode='P0002';end if;
 if (_decision='approve' and v_r.status not in ('requested','under_review','more_info')) or (_decision='processing' and v_r.status<>'approved') or (_decision='reject' and v_r.status not in ('requested','under_review','more_info')) or (_decision='more_info' and v_r.status in ('completed','rejected')) then raise exception 'This refund action is not allowed from the current status.' using errcode='23514';end if;
 if _decision='reject' then update public.refund_requests set status='rejected',decision_reason=btrim(_reason),reviewed_by=auth.uid(),reviewed_at=now() where refund_request_id=_request_id;
 elsif _decision='more_info' then update public.refund_requests set status='more_info',decision_reason=btrim(_reason),reviewed_by=auth.uid(),reviewed_at=now() where refund_request_id=_request_id;
 elsif _decision='approve' then update public.refund_requests set status='approved',decision_reason=btrim(_reason),reviewed_by=auth.uid(),reviewed_at=now() where refund_request_id=_request_id;
 elsif _decision='processing' then update public.refund_requests set status='processing',decision_reason=btrim(_reason),reviewed_by=auth.uid(),reviewed_at=now() where refund_request_id=_request_id;
 else if v_r.status not in ('approved','processing') or length(btrim(coalesce(_reference,'')))=0 then raise exception 'Approved refund and actual transfer reference required.' using errcode='23514';end if;
  perform 1 from public.payments where payment_id=v_r.payment_id for update;perform 1 from public.refund_requests where payment_id=v_r.payment_id and status in ('requested','under_review','approved','processing','more_info') order by refund_request_id for update;select amount_paise into v_paid from public.payments where payment_id=v_r.payment_id and status='confirmed';select coalesce(sum(amount_paise),0) into v_refunded from public.refunds where payment_id=v_r.payment_id and status='confirmed';if v_paid is null or v_r.requested_amount_paise>v_paid-v_refunded-(select coalesce(sum(requested_amount_paise),0) from public.refund_requests where payment_id=v_r.payment_id and status in ('requested','under_review','approved','processing','more_info') and refund_request_id<>_request_id) then raise exception 'Refund amount exceeds remaining confirmed payment.' using errcode='23514';end if;
  insert into public.refunds(participant_id,payment_id,invoice_id,amount_paise,reason,refunded_at,status,transaction_reference,processed_by) values(v_r.participant_id,v_r.payment_id,v_r.invoice_id,v_r.requested_amount_paise,btrim(_reason),now(),'confirmed',btrim(_reference),auth.uid()) returning refund_id into v_refund;
  update public.refund_requests set status='completed',decision_reason=btrim(_reason),reviewed_by=auth.uid(),reviewed_at=now(),refund_id=v_refund where refund_request_id=_request_id;
 end if;
 insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(v_r.invoice_id,'refund_'||_decision,auth.uid(),jsonb_build_object('refund_request_id',_request_id,'reason',_reason,'reference',_reference));select auth_user_id into v_auth from public.participants where participant_id=v_r.participant_id;if v_auth is not null then insert into public.notifications(user_id,title,body,category) values(v_auth,'Refund request update',btrim(_reason),'payment');end if;return v_refund;
end;$$;
revoke all on function public.review_refund_request(uuid,text,text,text) from public,anon;grant execute on function public.review_refund_request(uuid,text,text,text) to authenticated;

create or replace function public.submit_invoice_dispute(_invoice_id uuid,_reason text) returns uuid language plpgsql security definer set search_path='' as $$declare v_id uuid;begin if auth.uid() is null or length(btrim(coalesce(_reason,'')))=0 then raise exception 'Reason required.' using errcode='22023';end if;insert into public.invoice_disputes(participant_id,invoice_id,reason,created_by) select p.participant_id,_invoice_id,btrim(_reason),auth.uid() from public.invoices i join public.participants p on p.participant_id=i.participant_id where i.invoice_id=_invoice_id and i.status<>'draft' and p.auth_user_id=auth.uid() returning dispute_id into v_id;if v_id is null then raise exception 'Invoice not found.' using errcode='P0002';end if;insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(_invoice_id,'invoice_disputed',auth.uid(),jsonb_build_object('reason',_reason));insert into public.notifications(user_id,title,body,category) select ur.user_id,'Member payment query','A member raised a payment query for invoice '||_invoice_id::text||'.','payment' from public.user_roles ur where ur.role in ('finance','admin');return v_id;end;$$;
revoke all on function public.submit_invoice_dispute(uuid,text) from public,anon;grant execute on function public.submit_invoice_dispute(uuid,text) to authenticated;
create or replace function public.resolve_invoice_dispute(_dispute_id uuid,_resolution text) returns boolean language plpgsql security definer set search_path='' as $$declare v_d public.invoice_disputes%rowtype;v_auth uuid;begin if not public.is_finance_or_admin() or length(btrim(coalesce(_resolution,'')))=0 then raise exception 'Finance access and resolution note required.' using errcode='42501';end if;select * into v_d from public.invoice_disputes where dispute_id=_dispute_id for update;if not found then raise exception 'Dispute not found.' using errcode='P0002';end if;update public.invoice_disputes set status='resolved',resolution=btrim(_resolution),resolved_by=auth.uid(),resolved_at=now() where dispute_id=_dispute_id;insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(v_d.invoice_id,'invoice_dispute_resolved',auth.uid(),jsonb_build_object('resolution',_resolution));select auth_user_id into v_auth from public.participants where participant_id=v_d.participant_id;if v_auth is not null then insert into public.notifications(user_id,title,body,category) values(v_auth,'Payment query reviewed',btrim(_resolution),'payment');end if;return true;end;$$;
revoke all on function public.resolve_invoice_dispute(uuid,text) from public,anon;grant execute on function public.resolve_invoice_dispute(uuid,text) to authenticated;

create or replace function public.record_payment_invoice_event() returns trigger language plpgsql security definer set search_path='' as $$begin if tg_op='INSERT' then insert into public.payment_invoice_events(invoice_id,event_type,actor_user_id,details) values(new.invoice_id,'payment_transaction_'||new.status,auth.uid(),jsonb_build_object('payment_id',new.payment_id,'amount_paise',new.amount_paise,'method',new.payment_method));elsif old.status is distinct from new.status then insert into public.payment_invoice_events(invoice_id,payment_id,event_type,actor_user_id,details) values(new.invoice_id,new.payment_id,'payment_transaction_'||new.status,auth.uid(),jsonb_build_object('amount_paise',new.amount_paise));end if;return new;end;$$;
create trigger payments_invoice_events after insert or update on public.payments for each row execute function public.record_payment_invoice_event();

create or replace function public.save_payment_reminder_template(_key text,_body text) returns boolean language plpgsql security definer set search_path='' as $$begin if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;if _key not in ('upcoming_due','due_today','overdue') or length(btrim(coalesce(_body,'')))<10 then raise exception 'Reminder template is invalid.' using errcode='22023';end if;insert into public.payment_reminder_templates(template_key,body,updated_by,updated_at) values(_key,btrim(_body),auth.uid(),now()) on conflict(template_key) do update set body=excluded.body,updated_by=excluded.updated_by,updated_at=excluded.updated_at;return true;end;$$;
revoke all on function public.save_payment_reminder_template(text,text) from public,anon;grant execute on function public.save_payment_reminder_template(text,text) to authenticated;

-- Draft invoices remain hidden from members at the database layer, not only in the UI.
drop policy if exists financial_records_read_scoped on public.invoices;
create policy financial_records_read_scoped on public.invoices for select to authenticated using(
 public.is_finance_or_admin() or (status<>'draft' and participant_id in(select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())))
);
create or replace view public.invoice_balances with (security_barrier=true) as
select i.invoice_id,i.invoice_number,i.participant_id,i.membership_id,i.invoice_date,i.due_date,i.status,i.final_payable_paise,
 coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)::bigint as approved_adjustments_paise,
 coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0)::bigint as total_received_paise,
 (i.final_payable_paise+coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)-coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0))::bigint as amount_due_paise,
 coalesce((select sum(r.amount_paise) from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed'),0)::bigint as total_refunded_paise
from public.invoices i left join public.invoice_adjustments a on a.invoice_id=i.invoice_id group by i.invoice_id
having public.is_finance_or_admin() or (i.status<>'draft' and exists(select 1 from public.participants p where p.participant_id=i.participant_id and p.auth_user_id=(select auth.uid())));
grant select on public.invoice_balances to authenticated;
drop policy if exists payment_invoice_events_scoped_read on public.payment_invoice_events;
create policy payment_invoice_events_scoped_read on public.payment_invoice_events for select to authenticated using(
 public.is_finance_or_admin() or exists(select 1 from public.invoices i join public.participants p on p.participant_id=i.participant_id where i.invoice_id=payment_invoice_events.invoice_id and i.status<>'draft' and p.auth_user_id=(select auth.uid()))
);
