-- Member support requests reuse the canonical participant/auth linkage.
-- Staff visibility is restricted by category; members can read only their own requests.
-- All writes occur through checked SECURITY DEFINER RPCs; request history is preserved.

create table if not exists public.member_support_requests (
  request_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  category text not null check (category in ('general','payments','batch','sessions','technical','account')),
  subject text not null check (length(btrim(subject)) between 3 and 180),
  status text not null default 'open' check (status in ('open','in_progress','waiting_member','resolved','closed')),
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists member_support_requests_participant_idx
  on public.member_support_requests(participant_id,created_at desc);
create index if not exists member_support_requests_queue_idx
  on public.member_support_requests(status,category,created_at desc);
drop trigger if exists member_support_requests_updated_at on public.member_support_requests;
create trigger member_support_requests_updated_at before update on public.member_support_requests
  for each row execute function public.set_updated_at();

create table if not exists public.member_support_messages (
  message_id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.member_support_requests(request_id) on delete restrict,
  sender_user_id uuid references auth.users(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists member_support_messages_request_idx
  on public.member_support_messages(request_id,created_at);

create table if not exists public.member_support_status_history (
  history_id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.member_support_requests(request_id) on delete restrict,
  old_status text,
  new_status text not null check (new_status in ('open','in_progress','waiting_member','resolved','closed')),
  note text,
  changed_by uuid references auth.users(id) on delete set null,
  changed_at timestamptz not null default now()
);
create index if not exists member_support_status_history_request_idx
  on public.member_support_status_history(request_id,changed_at desc);

alter table public.member_support_requests enable row level security;
alter table public.member_support_messages enable row level security;
alter table public.member_support_status_history enable row level security;
revoke all on public.member_support_requests,public.member_support_messages,public.member_support_status_history from anon,authenticated;
grant select on public.member_support_requests,public.member_support_messages,public.member_support_status_history to authenticated;

drop policy if exists member_support_requests_read_scoped on public.member_support_requests;
create policy member_support_requests_read_scoped on public.member_support_requests for select to authenticated using (
  created_by=(select auth.uid())
  or public.is_admin()
  or public.has_role('community_growth'::public.app_role)
  or (category='payments' and public.has_role('finance'::public.app_role))
);
drop policy if exists member_support_messages_read_scoped on public.member_support_messages;
create policy member_support_messages_read_scoped on public.member_support_messages for select to authenticated using (
  exists (
    select 1 from public.member_support_requests r
    where r.request_id=member_support_messages.request_id
      and (r.created_by=(select auth.uid()) or public.is_admin()
        or public.has_role('community_growth'::public.app_role)
        or (r.category='payments' and public.has_role('finance'::public.app_role)))
  )
);
drop policy if exists member_support_history_read_scoped on public.member_support_status_history;
create policy member_support_history_read_scoped on public.member_support_status_history for select to authenticated using (
  exists (
    select 1 from public.member_support_requests r
    where r.request_id=member_support_status_history.request_id
      and (r.created_by=(select auth.uid()) or public.is_admin()
        or public.has_role('community_growth'::public.app_role)
        or (r.category='payments' and public.has_role('finance'::public.app_role)))
  )
);

create or replace function public.submit_member_support_request(_category text,_subject text,_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_participant uuid;v_request uuid;v_subject text;
begin
  if auth.uid() is null or not public.has_role('member'::public.app_role) then
    raise exception 'Member sign-in is required.' using errcode='42501';
  end if;
  if _category not in ('general','payments','batch','sessions','technical','account')
    or length(btrim(coalesce(_subject,''))) not between 3 and 180
    or length(btrim(coalesce(_body,''))) not between 10 and 5000 then
    raise exception 'Enter a valid category, subject and message.' using errcode='22023';
  end if;
  select participant_id into v_participant from public.participants
    where auth_user_id=auth.uid() and administrative_status='active'
      and registration_status in ('onboarding','active');
  if v_participant is null then raise exception 'No active participant record is linked to this account.' using errcode='P0002';end if;
  v_subject:=btrim(_subject);
  insert into public.member_support_requests(participant_id,created_by,category,subject)
    values(v_participant,auth.uid(),_category,v_subject) returning request_id into v_request;
  insert into public.member_support_messages(request_id,sender_user_id,body)
    values(v_request,auth.uid(),btrim(_body));
  insert into public.notifications(user_id,title,body,category)
  select distinct ur.user_id,'New member support request',v_subject,'support'
  from public.user_roles ur
  where ur.role::text in ('admin','community_growth')
     or (_category='payments' and ur.role::text='finance');
  insert into public.member_support_status_history(request_id,old_status,new_status,note,changed_by)
    values(v_request,null,'open','Member request submitted.',auth.uid());
  return v_request;
end;$$;
revoke all on function public.submit_member_support_request(text,text,text) from public,anon;
grant execute on function public.submit_member_support_request(text,text,text) to authenticated;

create or replace function public.reply_to_member_support_request(_request_id uuid,_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_request public.member_support_requests%rowtype;v_message uuid;v_staff boolean;v_allowed boolean;
begin
  if auth.uid() is null or length(btrim(coalesce(_body,''))) not between 1 and 5000 then
    raise exception 'Sign in and enter a reply of up to 5,000 characters.' using errcode='22023';
  end if;
  select * into v_request from public.member_support_requests where request_id=_request_id for update;
  if not found then raise exception 'Support request not found.' using errcode='P0002';end if;
  v_staff:=public.is_admin() or public.has_role('community_growth'::public.app_role)
    or (v_request.category='payments' and public.has_role('finance'::public.app_role));
  v_allowed:=v_staff or v_request.created_by=auth.uid();
  if not v_allowed then raise exception 'You cannot access this support request.' using errcode='42501';end if;
  if v_request.status in ('resolved','closed') then raise exception 'Reopen this request before adding a reply.' using errcode='23514';end if;
  insert into public.member_support_messages(request_id,sender_user_id,body)
    values(_request_id,auth.uid(),btrim(_body)) returning message_id into v_message;
  if v_staff then
    if v_request.created_by is not null then
      insert into public.notifications(user_id,title,body,category)
        values(v_request.created_by,'Support team replied',v_request.subject,'support');
    end if;
    if v_request.status='waiting_member' then
      update public.member_support_requests set status='open' where request_id=_request_id;
      insert into public.member_support_status_history(request_id,old_status,new_status,note,changed_by)
        values(_request_id,'waiting_member','open','Support team replied.',auth.uid());
    end if;
  else
    insert into public.notifications(user_id,title,body,category)
      select distinct ur.user_id,'Member replied to support request',v_request.subject,'support'
      from public.user_roles ur where ur.role::text in ('admin','community_growth')
        or (v_request.category='payments' and ur.role::text='finance');
  end if;
  return v_message;
end;$$;
revoke all on function public.reply_to_member_support_request(uuid,text) from public,anon;
grant execute on function public.reply_to_member_support_request(uuid,text) to authenticated;

create or replace function public.review_member_support_request(_request_id uuid,_status text,_note text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_request public.member_support_requests%rowtype;v_staff boolean;
begin
  select * into v_request from public.member_support_requests where request_id=_request_id for update;
  if not found then raise exception 'Support request not found.' using errcode='P0002';end if;
  v_staff:=public.is_admin() or public.has_role('community_growth'::public.app_role)
    or (v_request.category='payments' and public.has_role('finance'::public.app_role));
  if auth.uid() is null or not v_staff then raise exception 'You do not have permission to update this request.' using errcode='42501';end if;
  if _status not in ('open','in_progress','waiting_member','resolved','closed')
    or length(btrim(coalesce(_note,'')))>2000
    or (_status in ('resolved','closed') and length(btrim(coalesce(_note,'')))=0) then
    raise exception 'Choose a valid status; a resolution note is required to resolve or close.' using errcode='22023';
  end if;
  update public.member_support_requests set status=_status,
    resolution_note=case when _status in ('resolved','closed') then btrim(_note) else null end,
    resolved_at=case when _status in ('resolved','closed') then now() when _status in ('open','in_progress','waiting_member') then null else resolved_at end
  where request_id=_request_id;
  insert into public.member_support_status_history(request_id,old_status,new_status,note,changed_by)
    values(_request_id,v_request.status,_status,nullif(btrim(coalesce(_note,'')),''),auth.uid());
  if v_request.created_by is not null then
    insert into public.notifications(user_id,title,body,category)
      values(v_request.created_by,'Support request updated',coalesce(nullif(btrim(_note),''),v_request.subject),'support');
  end if;
  return true;
end;$$;
revoke all on function public.review_member_support_request(uuid,text,text) from public,anon;
grant execute on function public.review_member_support_request(uuid,text,text) to authenticated;

comment on table public.member_support_requests is 'Member-owned support requests; finance staff may see payment-category requests only.';
comment on table public.member_support_messages is 'Append-only member/team replies scoped to the owning support request.';
comment on table public.member_support_status_history is 'Append-only support request status history.';
