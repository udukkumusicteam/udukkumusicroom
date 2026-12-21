-- Member self-registration is held for explicit team approval. New Auth users
-- marked client_self_signup receive a participant row and an approval request,
-- but no member role until the admin review RPC approves them.
create table if not exists public.client_account_approval_requests (
  request_id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique references public.participants(participant_id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  request_status text not null default 'pending' check(request_status in ('pending','approved','rejected')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  review_note text
);
create index if not exists client_account_approval_queue_idx on public.client_account_approval_requests(request_status,requested_at desc);
alter table public.client_account_approval_requests enable row level security;
revoke all on public.client_account_approval_requests from anon,authenticated;
grant select on public.client_account_approval_requests to authenticated;
create policy client_account_approval_admin_read on public.client_account_approval_requests for select to authenticated using(public.is_admin());
create policy client_account_approval_owner_read on public.client_account_approval_requests for select to authenticated using(user_id=(select auth.uid()));

create or replace function public.create_client_self_signup_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_name text;v_participant uuid;
begin
  if new.raw_user_meta_data->>'client_self_signup' is distinct from 'true' then return new; end if;
  v_name:=btrim(coalesce(new.raw_user_meta_data->>'full_name',''));
  if length(v_name)<2 or length(v_name)>120 or new.email is null then
    raise exception 'A valid name and email are required for client signup.' using errcode='22023';
  end if;
  if exists(select 1 from public.participants p where lower(p.email)=lower(new.email)) then
    raise exception 'An existing participant record uses this email. Contact the team to link your account.' using errcode='23505';
  end if;
  insert into public.participants(auth_user_id,full_name,email,registration_status,administrative_status,registration_date)
  values(new.id,v_name,lower(new.email),'lead','active',current_date)
  returning participant_id into v_participant;
  insert into public.client_account_approval_requests(participant_id,user_id,full_name,email)
  values(v_participant,new.id,v_name,lower(new.email));
  return new;
end;
$$;
revoke all on function public.create_client_self_signup_request() from public,anon,authenticated;
create trigger auth_user_create_client_signup_request after insert on auth.users
for each row execute function public.create_client_self_signup_request();

create or replace function public.review_client_account_signup(_request_id uuid,_decision text,_review_note text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_req public.client_account_approval_requests%rowtype;v_confirmed_at timestamptz;
begin
  if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;
  if _decision not in ('approve','reject') then raise exception 'Decision must be approve or reject.' using errcode='22023';end if;
  select * into v_req from public.client_account_approval_requests where request_id=_request_id for update;
  if not found or v_req.request_status<>'pending' then raise exception 'Pending signup request not found.' using errcode='P0002';end if;
  if _decision='approve' then
    select u.email_confirmed_at into v_confirmed_at from auth.users u where u.id=v_req.user_id;
    if v_confirmed_at is null then raise exception 'The client must verify their email before approval.' using errcode='23514';end if;
    update public.participants set registration_status='onboarding',administrative_status='active'
      where participant_id=v_req.participant_id and auth_user_id=v_req.user_id;
    if not found then raise exception 'The participant record is no longer linked to this signup.' using errcode='23503';end if;
    insert into public.user_roles(user_id,role,assigned_by) values(v_req.user_id,'member'::public.app_role,auth.uid()) on conflict(user_id,role) do nothing;
    update public.client_account_approval_requests set request_status='approved',reviewed_at=now(),reviewed_by=auth.uid(),review_note=nullif(btrim(coalesce(_review_note,'')),'') where request_id=_request_id;
  else
    update public.client_account_approval_requests set request_status='rejected',reviewed_at=now(),reviewed_by=auth.uid(),review_note=nullif(btrim(coalesce(_review_note,'')),'') where request_id=_request_id;
  end if;
  return true;
end;
$$;
revoke all on function public.review_client_account_signup(uuid,text,text) from public,anon;
grant execute on function public.review_client_account_signup(uuid,text,text) to authenticated;
