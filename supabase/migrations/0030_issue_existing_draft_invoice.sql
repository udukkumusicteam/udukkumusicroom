-- Let finance/admin issue an existing draft invoice without creating a duplicate.
-- The invoice's existing amount, membership, due date, instructions and messages remain unchanged.
create or replace function public.issue_draft_invoice(_invoice_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices%rowtype;
  v_auth_user_id uuid;
begin
  if not public.is_finance_or_admin() then
    raise exception 'Finance or administrator access required.' using errcode = '42501';
  end if;

  select * into v_invoice
  from public.invoices
  where invoice_id = _invoice_id
  for update;

  if not found then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;

  if v_invoice.status <> 'draft' then
    raise exception 'Only draft invoices can be issued.' using errcode = '23514';
  end if;

  update public.invoices
  set status = 'issued'
  where invoice_id = _invoice_id;

  select auth_user_id into v_auth_user_id
  from public.participants
  where participant_id = v_invoice.participant_id;

  if v_auth_user_id is not null then
    insert into public.notifications(user_id, participant_id, title, body, category)
    values (
      v_auth_user_id,
      v_invoice.participant_id,
      'New membership invoice',
      'Invoice ' || v_invoice.invoice_number || ' is ready in your Member Portal.',
      'payment'
    );
  end if;

  insert into public.payment_invoice_events(invoice_id, event_type, actor_user_id, details)
  values (
    _invoice_id,
    'invoice_issued',
    auth.uid(),
    jsonb_build_object('invoice_number', v_invoice.invoice_number, 'issued_from_draft', true)
  );

  return _invoice_id;
end;
$$;

revoke all on function public.issue_draft_invoice(uuid) from public, anon;
grant execute on function public.issue_draft_invoice(uuid) to authenticated;
