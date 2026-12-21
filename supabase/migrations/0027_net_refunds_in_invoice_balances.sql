-- Refunds reduce net receipts and reopen the correct invoice balance.
-- Historical payment/refund rows remain immutable; invoice status is refreshed from them.
create or replace view public.invoice_balances with (security_barrier=true) as
select i.invoice_id,i.invoice_number,i.participant_id,i.membership_id,i.invoice_date,i.due_date,i.status,i.final_payable_paise,
 coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)::bigint as approved_adjustments_paise,
 coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0)::bigint as total_received_paise,
 (i.final_payable_paise
   +coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0)
   -coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0)
   +coalesce((select sum(r.amount_paise) from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed'),0))::bigint as amount_due_paise,
 coalesce((select sum(r.amount_paise) from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed'),0)::bigint as total_refunded_paise
from public.invoices i left join public.invoice_adjustments a on a.invoice_id=i.invoice_id group by i.invoice_id
having public.is_finance_or_admin() or (i.status<>'draft' and exists(select 1 from public.participants p where p.participant_id=i.participant_id and p.auth_user_id=(select auth.uid())));
grant select on public.invoice_balances to authenticated;

create or replace function public.refresh_invoice_payment_status()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_invoice uuid;v_target uuid;v_gross bigint;v_refunded bigint;v_received bigint;v_total bigint;v_status text;v_due date;v_new_status text;
begin
 -- Reconcile both invoices if a linked payment/refund/adjustment is reassigned.
 for v_target in
  select distinct target_id
  from unnest(array[
   case when tg_op<>'INSERT' then old.invoice_id end,
   case when tg_op<>'DELETE' then new.invoice_id end
  ]) as targets(target_id)
  where target_id is not null
 loop
  v_invoice:=v_target;
  select final_payable_paise,status,due_date into v_total,v_status,v_due from public.invoices where invoice_id=v_invoice;
  if not found or v_status in ('draft','cancelled') then continue;end if;
  select v_total+coalesce(sum(case when status='approved' and adjustment_kind='debit' then amount_paise when status='approved' and adjustment_kind='credit' then -amount_paise else 0 end),0)
  into v_total from public.invoice_adjustments where invoice_id=v_invoice;
  select coalesce(sum(amount_paise),0) into v_gross from public.payments where invoice_id=v_invoice and status='confirmed';
  select coalesce(sum(amount_paise),0) into v_refunded from public.refunds where invoice_id=v_invoice and status='confirmed';
  v_received:=greatest(v_gross-v_refunded,0);
  if v_gross>0 and v_refunded>=v_total and v_total>0 then v_new_status:='refunded';
  elsif v_received>=v_total then v_new_status:='paid';
  elsif v_received>0 then v_new_status:='partially_paid';
  elsif v_due is not null and v_due<current_date then v_new_status:='overdue';
  else v_new_status:='issued';end if;
  if v_status is distinct from v_new_status then update public.invoices set status=v_new_status where invoice_id=v_invoice;end if;
 end loop;
 return null;
end;$$;
drop trigger if exists refunds_refresh_invoice on public.refunds;
create trigger refunds_refresh_invoice after insert or update or delete on public.refunds for each row execute function public.refresh_invoice_payment_status();

-- Correct legacy status after already-confirmed refunds, with a durable event for review.
with totals as (
 select i.invoice_id,i.status as old_status,i.final_payable_paise
  +coalesce(sum(case when a.status='approved' and a.adjustment_kind='debit' then a.amount_paise when a.status='approved' and a.adjustment_kind='credit' then -a.amount_paise else 0 end),0) as invoice_total,
  coalesce((select sum(p.amount_paise) from public.payments p where p.invoice_id=i.invoice_id and p.status='confirmed'),0) as gross_paid,
  coalesce((select sum(r.amount_paise) from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed'),0) as refunded,
  i.due_date
 from public.invoices i left join public.invoice_adjustments a on a.invoice_id=i.invoice_id
 where i.status not in ('draft','cancelled') and exists(select 1 from public.refunds r where r.invoice_id=i.invoice_id and r.status='confirmed')
 group by i.invoice_id
), desired as (
 select invoice_id,old_status,case
  when gross_paid>0 and refunded>=invoice_total and invoice_total>0 then 'refunded'
  when greatest(gross_paid-refunded,0)>=invoice_total then 'paid'
  when greatest(gross_paid-refunded,0)>0 then 'partially_paid'
  when due_date is not null and due_date<current_date then 'overdue'
  else 'issued' end as new_status
 from totals
), changed as (
 update public.invoices i set status=d.new_status from desired d
 where i.invoice_id=d.invoice_id and d.old_status is distinct from d.new_status
 returning i.invoice_id,i.status as new_status
)
insert into public.payment_invoice_events(invoice_id,event_type,details)
select c.invoice_id,'invoice_status_reconciled_after_refund',jsonb_build_object('previous_status',d.old_status,'new_status',c.new_status,'migration','0027_net_refunds_in_invoice_balances') from changed c join desired d on d.invoice_id=c.invoice_id;
