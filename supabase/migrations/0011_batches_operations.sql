-- Operational batch management. Existing batches, participants, memberships, sessions and assignments remain canonical.
alter table public.batches
  add column if not exists batch_code text,
  add column if not exists description text,
  add column if not exists batch_type text not null default 'custom',
  add column if not exists lifecycle_status text not null default 'active' check (lifecycle_status in ('draft','active','paused','completed','archived')),
  add column if not exists maximum_capacity integer not null default 20 check (maximum_capacity > 0),
  add column if not exists minimum_capacity integer check (minimum_capacity is null or minimum_capacity >= 0),
  add column if not exists waitlist_enabled boolean not null default false,
  add column if not exists allow_overbooking boolean not null default false,
  add column if not exists package_eligibility uuid[] not null default '{}',
  add column if not exists effective_start_date date not null default current_date,
  add column if not exists effective_end_date date,
  add column if not exists visible_to_members boolean not null default true,
  add column if not exists meeting_platform text,
  add column if not exists meeting_instructions text,
  add column if not exists internal_notes text,
  add column if not exists status_reason text,
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  add constraint batches_effective_period_check check (effective_end_date is null or effective_end_date >= effective_start_date);
create sequence if not exists public.umr_batch_code_seq start 1;
update public.batches set batch_code='UMR-B'||lpad(nextval('public.umr_batch_code_seq')::text,3,'0') where batch_code is null;
create unique index if not exists batches_batch_code_unique on public.batches(batch_code);
create or replace function public.set_batch_code() returns trigger language plpgsql set search_path='' as $$begin if new.batch_code is null then new.batch_code:='UMR-B'||lpad(nextval('public.umr_batch_code_seq')::text,3,'0');end if;return new;end;$$;
revoke all on function public.set_batch_code() from public,anon,authenticated;
create trigger batches_assign_human_code before insert on public.batches for each row execute function public.set_batch_code();
create index if not exists batches_lifecycle_active_idx on public.batches(lifecycle_status,active);

alter table public.participant_batch_assignments
  add column if not exists membership_id uuid references public.memberships(membership_id) on delete restrict,
  add column if not exists assignment_type text not null default 'new' check (assignment_type in ('new','transfer','reassignment','exception')),
  add column if not exists assignment_status text not null default 'active' check (assignment_status in ('active','ended','cancelled')),
  add column if not exists assignment_reason text,
  add column if not exists internal_notes text,
  add column if not exists updated_at timestamptz not null default now();
create index if not exists participant_batch_active_effective_idx on public.participant_batch_assignments(participant_id,starts_on,ends_on) where assignment_status='active';

create table if not exists public.batch_facilitator_assignments(
  facilitator_assignment_id uuid primary key default gen_random_uuid(),batch_id uuid not null references public.batches(batch_id) on delete restrict,
  facilitator_id uuid not null references public.profiles(user_id) on delete restrict,facilitator_role text not null default 'primary' check(facilitator_role in ('primary','backup')),
  effective_start_date date not null,effective_end_date date,assigned_by uuid references auth.users(id) on delete set null,created_at timestamptz not null default now(),
  check(effective_end_date is null or effective_end_date>=effective_start_date));
create index if not exists batch_facilitators_period_idx on public.batch_facilitator_assignments(batch_id,effective_start_date,effective_end_date);
create or replace function public.sync_batch_facilitator_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.facilitator_user_id is not distinct from new.facilitator_user_id then return new;end if;
 if tg_op='UPDATE' then update public.batch_facilitator_assignments set effective_end_date=current_date-1 where batch_id=new.batch_id and facilitator_role='primary' and effective_end_date is null;end if;
 if new.facilitator_user_id is not null then insert into public.batch_facilitator_assignments(batch_id,facilitator_id,facilitator_role,effective_start_date,assigned_by) values(new.batch_id,new.facilitator_user_id,'primary',current_date,auth.uid());end if;
 return new;
end;$$;
revoke all on function public.sync_batch_facilitator_history() from public,anon,authenticated;
create trigger batches_facilitator_history after insert or update on public.batches for each row execute function public.sync_batch_facilitator_history();

create table if not exists public.batch_transfer_requests(
  transfer_request_id uuid primary key default gen_random_uuid(),participant_id uuid not null references public.participants(participant_id) on delete restrict,
  current_batch_id uuid references public.batches(batch_id) on delete restrict,requested_batch_id uuid references public.batches(batch_id) on delete restrict,
  requested_by uuid references auth.users(id) on delete set null,requested_start_date date not null,reason text not null check(length(btrim(reason))>0),
  request_status text not null default 'submitted' check(request_status in ('submitted','under_review','approved','rejected','completed','cancelled')),
  reviewed_by uuid references auth.users(id) on delete set null,reviewed_at timestamptz,decision_notes text,created_at timestamptz not null default now(),completed_at timestamptz);
create index if not exists batch_transfer_status_idx on public.batch_transfer_requests(request_status,created_at desc);

create table if not exists public.batch_waitlist(
  waitlist_id uuid primary key default gen_random_uuid(),batch_id uuid not null references public.batches(batch_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,membership_id uuid references public.memberships(membership_id) on delete restrict,
  waitlist_position integer not null,requested_at timestamptz not null default now(),waitlist_status text not null default 'waiting' check(waitlist_status in ('waiting','promoted','withdrawn')),
  promoted_at timestamptz,unique(batch_id,participant_id,waitlist_status));

create table if not exists public.batch_activity_logs(
  activity_id uuid primary key default gen_random_uuid(),batch_id uuid references public.batches(batch_id) on delete restrict,
  action text not null,related_participant_id uuid references public.participants(participant_id) on delete restrict,
  old_value jsonb,new_value jsonb,performed_by uuid references auth.users(id) on delete set null,performed_at timestamptz not null default now(),notes text);
create index if not exists batch_activity_history_idx on public.batch_activity_logs(batch_id,performed_at desc);
create or replace function public.log_batch_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then insert into public.batch_activity_logs(batch_id,action,new_value,performed_by) values(new.batch_id,'batch_created',to_jsonb(new),auth.uid());return new;end if;
 if to_jsonb(old)-'updated_at' is distinct from to_jsonb(new)-'updated_at' then insert into public.batch_activity_logs(batch_id,action,old_value,new_value,performed_by,notes) values(new.batch_id,'batch_updated',to_jsonb(old),to_jsonb(new),auth.uid(),new.status_reason);end if;
 return new;
end;$$;
revoke all on function public.log_batch_change() from public,anon,authenticated;
create trigger batches_activity_history after insert or update on public.batches for each row execute function public.log_batch_change();

alter table public.batch_facilitator_assignments enable row level security;
alter table public.batch_transfer_requests enable row level security;
alter table public.batch_waitlist enable row level security;
alter table public.batch_activity_logs enable row level security;
revoke all on public.batch_facilitator_assignments,public.batch_transfer_requests,public.batch_waitlist,public.batch_activity_logs from anon,authenticated;
grant select on public.batch_facilitator_assignments,public.batch_transfer_requests,public.batch_waitlist,public.batch_activity_logs to authenticated;
grant insert on public.batch_activity_logs to authenticated;
create policy batch_activity_admin_insert on public.batch_activity_logs for insert to authenticated with check(public.is_admin());
create policy batch_facilitators_read_team on public.batch_facilitator_assignments for select to authenticated using(public.is_admin() or public.has_role('facilitator'::public.app_role) or exists(select 1 from public.participant_batch_assignments a where a.batch_id=batch_facilitator_assignments.batch_id and exists(select 1 from public.participants p where p.participant_id=a.participant_id and p.auth_user_id=(select auth.uid()))));
create policy batch_transfers_read_scoped on public.batch_transfer_requests for select to authenticated using(public.is_admin() or public.has_role('community_growth'::public.app_role) or requested_by=(select auth.uid()));
create policy batch_waitlist_read_staff on public.batch_waitlist for select to authenticated using(public.is_admin() or public.has_role('community_growth'::public.app_role));
create policy batch_activity_read_staff on public.batch_activity_logs for select to authenticated using(public.is_admin() or public.has_role('community_growth'::public.app_role) or (public.has_role('facilitator'::public.app_role) and exists(select 1 from public.batches b where b.batch_id=batch_activity_logs.batch_id and b.facilitator_user_id=(select auth.uid()))));

-- Admin-only assignment operation: lock batch, enforce eligibility/capacity and retain history.
create or replace function public.assign_participant_to_batch(_participant_id uuid,_membership_id uuid,_batch_id uuid,_starts_on date,_reason text default null,_allow_exception boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_batch public.batches%rowtype;v_membership public.memberships%rowtype;v_count integer;v_assignment uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;
 if _starts_on is null or _starts_on<current_date then raise exception 'Assignments must start today or on a future date.' using errcode='22023';end if;
 select * into v_batch from public.batches where batch_id=_batch_id for update;
 if not found or v_batch.lifecycle_status not in ('active','draft') or (not v_batch.active and v_batch.lifecycle_status<>'draft') then raise exception 'This batch is not accepting assignments.' using errcode='23514';end if;
 select * into v_membership from public.memberships where membership_id=_membership_id and participant_id=_participant_id for update;
 if not found then raise exception 'Membership does not belong to this participant.' using errcode='23503';end if;
 if v_membership.status<>'active' and not _allow_exception then raise exception 'Only active memberships can be assigned; administrator exception required.' using errcode='23514';end if;
 if v_membership.starts_on>_starts_on or (v_membership.ends_on is not null and v_membership.ends_on<_starts_on) then raise exception 'Membership is not effective on the assignment date.' using errcode='23514';end if;
 if cardinality(v_batch.package_eligibility)>0 and not (v_membership.package_id=any(v_batch.package_eligibility)) and not _allow_exception then raise exception 'Membership package is not eligible for this batch.' using errcode='23514';end if;
 if exists(select 1 from public.participant_batch_assignments a where a.participant_id=_participant_id and a.assignment_status='active' and a.starts_on<=_starts_on and (a.ends_on is null or a.ends_on>=_starts_on)) then raise exception 'Participant already has an active batch. Use the transfer workflow.' using errcode='23505';end if;
 select count(distinct participant_id) into v_count from public.participant_batch_assignments where batch_id=_batch_id and assignment_status='active' and starts_on<=_starts_on and (ends_on is null or ends_on>=_starts_on);
 if v_count>=v_batch.maximum_capacity and not (v_batch.allow_overbooking and _allow_exception) then raise exception 'Batch is at capacity.' using errcode='23514';end if;
 insert into public.participant_batch_assignments(participant_id,batch_id,membership_id,starts_on,assigned_facilitator_id,assignment_type,assignment_status,change_reason,created_by)
 values(_participant_id,_batch_id,_membership_id,_starts_on,v_batch.facilitator_user_id,case when _allow_exception then 'exception' else 'new' end,'active',nullif(btrim(_reason),''),auth.uid()) returning assignment_id into v_assignment;
 insert into public.batch_activity_logs(batch_id,action,related_participant_id,new_value,performed_by,notes) values(_batch_id,'participant_assigned',_participant_id,jsonb_build_object('assignment_id',v_assignment,'membership_id',_membership_id,'starts_on',_starts_on),auth.uid(),_reason);
 insert into public.notifications(user_id,participant_id,title,body,category)
 select p.auth_user_id,p.participant_id,'Batch assignment updated','You have been assigned to '||v_batch.name||' from '||_starts_on::text||'.','batch'
 from public.participants p where p.participant_id=_participant_id and p.auth_user_id is not null;
 insert into public.session_participants(session_id,participant_id,roster_status)
 select s.session_id,_participant_id,'expected' from public.sessions s where s.batch_id=_batch_id and s.starts_at>=(_starts_on::timestamp at time zone v_batch.timezone) and s.status='upcoming'
 and not exists(select 1 from public.session_participants sp where sp.session_id=s.session_id and sp.participant_id=_participant_id);
 return v_assignment;
end;$$;
revoke all on function public.assign_participant_to_batch(uuid,uuid,uuid,date,text,boolean) from public,anon;
grant execute on function public.assign_participant_to_batch(uuid,uuid,uuid,date,text,boolean) to authenticated;

create or replace function public.transfer_participant_batch(_participant_id uuid,_new_batch_id uuid,_effective_date date,_reason text,_allow_exception boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_old public.participant_batch_assignments%rowtype;v_new uuid;v_membership uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;
 if _effective_date<=current_date or length(btrim(coalesce(_reason,'')))=0 then raise exception 'Choose a future transfer date and enter a reason.' using errcode='22023';end if;
 select * into v_old from public.participant_batch_assignments where participant_id=_participant_id and assignment_status='active' and starts_on<=_effective_date and (ends_on is null or ends_on>=_effective_date) order by starts_on desc limit 1 for update;
 if not found then raise exception 'No current assignment was found.' using errcode='P0002';end if;
 select membership_id into v_membership from public.participant_batch_assignments where assignment_id=v_old.assignment_id;
 if v_membership is null then select membership_id into v_membership from public.memberships where participant_id=_participant_id and status='active' and starts_on<=_effective_date and (ends_on is null or ends_on>=_effective_date) order by starts_on desc limit 1;end if;
 if v_membership is null then raise exception 'A valid membership is required for transfer.' using errcode='23503';end if;
 update public.participant_batch_assignments set ends_on=_effective_date-1,assignment_status='ended',updated_at=now() where assignment_id=v_old.assignment_id;
 v_new:=public.assign_participant_to_batch(_participant_id,v_membership,_new_batch_id,_effective_date,_reason,_allow_exception);
 update public.participant_batch_assignments set assignment_type='transfer' where assignment_id=v_new;
 insert into public.batch_activity_logs(batch_id,action,related_participant_id,old_value,new_value,performed_by,notes) values(v_old.batch_id,'participant_transferred_out',_participant_id,to_jsonb(v_old),jsonb_build_object('destination_batch_id',_new_batch_id,'effective_date',_effective_date),auth.uid(),_reason);
 return v_new;
end;$$;
revoke all on function public.transfer_participant_batch(uuid,uuid,date,text,boolean) from public,anon;
grant execute on function public.transfer_participant_batch(uuid,uuid,date,text,boolean) to authenticated;

create or replace function public.submit_batch_transfer_request(_requested_batch_id uuid,_requested_start_date date,_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_participant uuid;v_current uuid;v_request uuid;
begin
 if auth.uid() is null then raise exception 'Sign in is required.' using errcode='42501';end if;
 select participant_id into v_participant from public.participants where auth_user_id=auth.uid();
 if v_participant is null then raise exception 'Participant profile not found.' using errcode='P0002';end if;
 if length(btrim(coalesce(_reason,'')))=0 or _requested_start_date<=current_date then raise exception 'Enter a reason and a valid requested date.' using errcode='22023';end if;
 if _requested_batch_id is not null and not exists(select 1 from public.batches where batch_id=_requested_batch_id and lifecycle_status='active' and visible_to_members) then raise exception 'Requested batch is unavailable.' using errcode='23514';end if;
 select batch_id into v_current from public.participant_batch_assignments where participant_id=v_participant and assignment_status='active' and starts_on<=current_date and (ends_on is null or ends_on>=current_date) order by starts_on desc limit 1;
 insert into public.batch_transfer_requests(participant_id,current_batch_id,requested_batch_id,requested_by,requested_start_date,reason)
 values(v_participant,v_current,_requested_batch_id,auth.uid(),_requested_start_date,btrim(_reason)) returning transfer_request_id into v_request;
 return v_request;
end;$$;
revoke all on function public.submit_batch_transfer_request(uuid,date,text) from public,anon;
grant execute on function public.submit_batch_transfer_request(uuid,date,text) to authenticated;

create or replace function public.review_batch_transfer_request(_request_id uuid,_decision text,_notes text)
returns text language plpgsql security definer set search_path='' as $$
declare v_req public.batch_transfer_requests%rowtype;v_membership uuid;v_auth uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;
 if _decision not in ('approve','reject') or length(btrim(coalesce(_notes,'')))=0 then raise exception 'Choose approve/reject and document the decision.' using errcode='22023';end if;
 select * into v_req from public.batch_transfer_requests where transfer_request_id=_request_id for update;
 if not found or v_req.request_status not in ('submitted','under_review') then raise exception 'This request is no longer awaiting review.' using errcode='23514';end if;
 if _decision='reject' then update public.batch_transfer_requests set request_status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),decision_notes=btrim(_notes) where transfer_request_id=_request_id;
 else
  if v_req.requested_batch_id is not null then
   if v_req.current_batch_id is not null then perform public.transfer_participant_batch(v_req.participant_id,v_req.requested_batch_id,v_req.requested_start_date,'Member request: '||v_req.reason||' | '||btrim(_notes),false);
   else select membership_id into v_membership from public.memberships where participant_id=v_req.participant_id and status='active' and starts_on<=v_req.requested_start_date and (ends_on is null or ends_on>=v_req.requested_start_date) order by starts_on desc limit 1; if v_membership is null then raise exception 'No active membership for the requested date.' using errcode='23514';end if;perform public.assign_participant_to_batch(v_req.participant_id,v_membership,v_req.requested_batch_id,v_req.requested_start_date,'Approved member batch request: '||btrim(_notes),false);end if;
   update public.batch_transfer_requests set request_status='completed',reviewed_by=auth.uid(),reviewed_at=now(),decision_notes=btrim(_notes),completed_at=now() where transfer_request_id=_request_id;
  else update public.batch_transfer_requests set request_status='approved',reviewed_by=auth.uid(),reviewed_at=now(),decision_notes=btrim(_notes) where transfer_request_id=_request_id;end if;
 end if;
 select auth_user_id into v_auth from public.participants where participant_id=v_req.participant_id;
 if v_auth is not null then insert into public.notifications(user_id,participant_id,title,body,category) values(v_auth,v_req.participant_id,case when _decision='approve' then 'Batch request reviewed' else 'Batch request update' end,case when _decision='approve' then 'Your batch request was approved. ' else 'Your batch request was not approved. ' end||btrim(_notes),'batch');end if;
 return case when _decision='approve' then 'approved' else 'rejected' end;
end;$$;
revoke all on function public.review_batch_transfer_request(uuid,text,text) from public,anon;
grant execute on function public.review_batch_transfer_request(uuid,text,text) to authenticated;

create or replace function public.add_participant_to_batch_waitlist(_participant_id uuid,_membership_id uuid,_batch_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_batch public.batches%rowtype;v_pos integer;v_id uuid;v_auth uuid;
begin
 if not public.is_admin() then raise exception 'Administrator access required.' using errcode='42501';end if;
 select * into v_batch from public.batches where batch_id=_batch_id for update;
 if not found or not v_batch.waitlist_enabled or v_batch.lifecycle_status<>'active' then raise exception 'This batch does not accept waitlist entries.' using errcode='23514';end if;
 if not exists(select 1 from public.memberships where membership_id=_membership_id and participant_id=_participant_id and status='active') then raise exception 'An active membership is required.' using errcode='23514';end if;
 if exists(select 1 from public.participant_batch_assignments where participant_id=_participant_id and assignment_status='active' and starts_on<=current_date and (ends_on is null or ends_on>=current_date)) then raise exception 'Transfer an existing assignment instead of adding to waitlist.' using errcode='23505';end if;
 if exists(select 1 from public.batch_waitlist where batch_id=_batch_id and participant_id=_participant_id and waitlist_status='waiting') then raise exception 'Participant is already on this waitlist.' using errcode='23505';end if;
 select coalesce(max(waitlist_position),0)+1 into v_pos from public.batch_waitlist where batch_id=_batch_id and waitlist_status='waiting';
 insert into public.batch_waitlist(batch_id,participant_id,membership_id,waitlist_position) values(_batch_id,_participant_id,_membership_id,v_pos) returning waitlist_id into v_id;
 insert into public.batch_activity_logs(batch_id,action,related_participant_id,new_value,performed_by) values(_batch_id,'participant_waitlisted',_participant_id,jsonb_build_object('waitlist_id',v_id,'position',v_pos),auth.uid());
 select auth_user_id into v_auth from public.participants where participant_id=_participant_id;
 if v_auth is not null then insert into public.notifications(user_id,participant_id,title,body,category) values(v_auth,_participant_id,'Batch waitlist update','You have been added to the waitlist for '||v_batch.name||' at position '||v_pos||'.','batch');end if;
 return v_id;
end;$$;
revoke all on function public.add_participant_to_batch_waitlist(uuid,uuid,uuid) from public,anon;
grant execute on function public.add_participant_to_batch_waitlist(uuid,uuid,uuid) to authenticated;
