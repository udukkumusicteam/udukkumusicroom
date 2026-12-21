-- Structured, recipient-scoped Udukku communications. Dashboard delivery is
-- represented by a delivered recipient row; external email is never assumed.
create table if not exists public.community_messages (
  message_id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 180),
  body text not null check (length(btrim(body)) between 1 and 12000),
  audience_type text not null check (audience_type in ('global','batch','session','individual')),
  batch_id uuid references public.batches(batch_id) on delete restrict,
  session_id uuid references public.sessions(session_id) on delete restrict,
  participant_id uuid references public.participants(participant_id) on delete restrict,
  sender_id uuid not null references auth.users(id) on delete restrict,
  priority text not null default 'normal' check (priority in ('normal','important','urgent')),
  publication_status text not null default 'draft' check (publication_status in ('draft','scheduled','published','archived','cancelled')),
  is_pinned boolean not null default false,
  allow_replies boolean not null default false,
  scheduled_at timestamptz,
  published_at timestamptz,
  expires_at timestamptz,
  attachment_url text,
  image_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_messages_audience_target_check check (
    (audience_type='global' and batch_id is null and session_id is null and participant_id is null) or
    (audience_type='batch' and batch_id is not null and session_id is null and participant_id is null) or
    (audience_type='session' and session_id is not null and batch_id is null and participant_id is null) or
    (audience_type='individual' and participant_id is not null and batch_id is null and session_id is null)
  ),
  constraint community_messages_expiry_check check (expires_at is null or scheduled_at is null or expires_at>scheduled_at)
);
create index if not exists community_messages_status_schedule_idx on public.community_messages(publication_status,scheduled_at);
create index if not exists community_messages_published_idx on public.community_messages(published_at desc) where publication_status in ('published','archived');
create index if not exists community_messages_audience_batch_idx on public.community_messages(batch_id,published_at desc) where audience_type='batch';
create index if not exists community_messages_audience_session_idx on public.community_messages(session_id,published_at desc) where audience_type='session';

create table if not exists public.community_message_recipients (
  recipient_row_id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.community_messages(message_id) on delete restrict,
  participant_id uuid not null references public.participants(participant_id) on delete restrict,
  delivery_status text not null default 'pending' check (delivery_status in ('pending','delivered','read','failed')),
  delivered_at timestamptz,
  read_at timestamptz,
  notification_status text not null default 'not_sent' check (notification_status in ('not_sent','sent','failed')),
  created_at timestamptz not null default now(),
  unique(message_id,participant_id)
);
create index if not exists community_message_recipients_member_idx on public.community_message_recipients(participant_id,read_at,message_id);
create index if not exists community_message_recipients_message_idx on public.community_message_recipients(message_id,delivery_status,read_at);

create table if not exists public.community_message_versions (
  version_id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.community_messages(message_id) on delete restrict,
  title text not null,
  body text not null,
  priority text not null,
  edited_by uuid references auth.users(id) on delete set null,
  edited_at timestamptz not null default now()
);
create table if not exists public.community_message_activity_logs (
  activity_id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.community_messages(message_id) on delete restrict,
  action text not null,
  actor_id uuid references auth.users(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists community_message_activity_recent_idx on public.community_message_activity_logs(created_at desc);
create table if not exists public.community_message_replies (
  reply_id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.community_messages(message_id) on delete restrict,
  participant_id uuid references public.participants(participant_id) on delete restrict,
  author_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create table if not exists public.community_notification_preferences (
  participant_id uuid primary key references public.participants(participant_id) on delete restrict,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.community_messages enable row level security;
alter table public.community_message_recipients enable row level security;
alter table public.community_message_versions enable row level security;
alter table public.community_message_activity_logs enable row level security;
alter table public.community_message_replies enable row level security;
alter table public.community_notification_preferences enable row level security;
revoke all on public.community_messages,public.community_message_recipients,public.community_message_versions,public.community_message_activity_logs,public.community_message_replies,public.community_notification_preferences from anon,authenticated;
grant select on public.community_messages,public.community_message_recipients,public.community_message_versions,public.community_message_activity_logs,public.community_message_replies,public.community_notification_preferences to authenticated;

create or replace function public.can_view_community_message(_message_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.community_messages m where m.message_id=_message_id and (
    public.is_admin() or public.has_role('community_growth'::public.app_role) or m.sender_id=(select auth.uid()) or
    (public.has_role('facilitator'::public.app_role) and (
      (m.audience_type='session' and exists(select 1 from public.sessions s where s.session_id=m.session_id and s.facilitator_user_id=(select auth.uid()))) or
      (m.audience_type='batch' and exists(select 1 from public.batches b where b.batch_id=m.batch_id and b.facilitator_user_id=(select auth.uid())))
    )) or exists(select 1 from public.community_message_recipients r join public.participants p on p.participant_id=r.participant_id
      where r.message_id=m.message_id and p.auth_user_id=(select auth.uid())
        and m.publication_status in ('published','archived') and (m.expires_at is null or m.expires_at>now()))
  ));
$$;
revoke all on function public.can_view_community_message(uuid) from public,anon;
grant execute on function public.can_view_community_message(uuid) to authenticated;
create policy community_messages_team_read on public.community_messages for select to authenticated using (public.can_view_community_message(message_id));
create policy community_recipients_owner_or_team_read on public.community_message_recipients for select to authenticated using (
  participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid()))
  or public.can_view_community_message(message_id)
);
create policy community_versions_team_read on public.community_message_versions for select to authenticated using (
  public.can_view_community_message(community_message_versions.message_id)
);
create policy community_activity_team_read on public.community_message_activity_logs for select to authenticated using (public.is_admin() or public.has_role('community_growth'::public.app_role));
create policy community_replies_scoped_read on public.community_message_replies for select to authenticated using (
  public.can_view_community_message(community_message_replies.message_id)
);
create policy community_notification_preferences_owner_read on public.community_notification_preferences for select to authenticated using (
  participant_id in (select p.participant_id from public.participants p where p.auth_user_id=(select auth.uid())) or public.is_admin()
);

create or replace function public.community_insert_recipients(_message_id uuid,_published_at timestamptz)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_message public.community_messages%rowtype;v_count integer:=0;v_day date;
begin
  select * into v_message from public.community_messages where message_id=_message_id for update;
  if not found then raise exception 'Message not found.' using errcode='P0002';end if;
  v_day:=coalesce(_published_at,now())::date;
  if v_message.audience_type='global' then
    insert into public.community_message_recipients(message_id,participant_id,delivery_status,delivered_at)
    select _message_id,p.participant_id,'delivered',now() from public.participants p
    where p.registration_status='active' and p.administrative_status='active'
      and exists(select 1 from public.memberships m where m.participant_id=p.participant_id and m.status='active' and m.starts_on<=v_day and (m.ends_on is null or m.ends_on>=v_day))
    on conflict(message_id,participant_id) do nothing;
  elsif v_message.audience_type='batch' then
    insert into public.community_message_recipients(message_id,participant_id,delivery_status,delivered_at)
    select _message_id,p.participant_id,'delivered',now() from public.participants p
    join public.participant_batch_assignments a on a.participant_id=p.participant_id and a.batch_id=v_message.batch_id and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date)
    join public.batches b on b.batch_id=a.batch_id
    where p.registration_status='active' and p.administrative_status='active'
      and a.starts_on<=((coalesce(_published_at,now()) at time zone coalesce(b.timezone,'Asia/Kolkata'))::date)
      and (a.ends_on is null or a.ends_on>=((coalesce(_published_at,now()) at time zone coalesce(b.timezone,'Asia/Kolkata'))::date))
    on conflict(message_id,participant_id) do nothing;
  elsif v_message.audience_type='session' then
    insert into public.community_message_recipients(message_id,participant_id,delivery_status,delivered_at)
    select _message_id,sp.participant_id,'delivered',now() from public.session_participants sp
    join public.participants p on p.participant_id=sp.participant_id
    where sp.session_id=v_message.session_id and sp.roster_status in ('expected','completed')
      and p.registration_status='active' and p.administrative_status='active'
    on conflict(message_id,participant_id) do nothing;
  else
    insert into public.community_message_recipients(message_id,participant_id,delivery_status,delivered_at)
    select _message_id,p.participant_id,'delivered',now() from public.participants p
    where p.participant_id=v_message.participant_id and p.registration_status='active' and p.administrative_status='active'
    on conflict(message_id,participant_id) do nothing;
  end if;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

create or replace function public.publish_due_community_messages()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_message record;v_count integer:=0;
begin
  update public.community_messages set publication_status='cancelled',updated_at=now()
  where publication_status='scheduled' and expires_at is not null and expires_at<=now();
  for v_message in select message_id,scheduled_at from public.community_messages
    where publication_status='scheduled' and scheduled_at<=now() and (expires_at is null or expires_at>now())
    order by scheduled_at for update skip locked
  loop
    update public.community_messages set publication_status='published',published_at=coalesce(scheduled_at,now()),updated_at=now() where message_id=v_message.message_id;
    perform public.community_insert_recipients(v_message.message_id,coalesce(v_message.scheduled_at,now()));
    insert into public.community_message_activity_logs(message_id,action,details) values(v_message.message_id,'published',jsonb_build_object('source','scheduled'));
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;

create or replace function public.save_community_message(
  _message_id uuid,_title text,_body text,_audience_type text,_batch_id uuid,_session_id uuid,_participant_id uuid,
  _priority text,_publication_status text,_scheduled_at timestamptz,_expires_at timestamptz,_attachment_url text,_image_url text,
  _is_pinned boolean default false,_allow_replies boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_actor uuid:=auth.uid();v_id uuid;v_existing public.community_messages%rowtype;v_is_admin boolean;v_growth boolean;v_facilitator boolean;v_finance boolean;v_recipients integer;
begin
  if v_actor is null then raise exception 'Sign in required.' using errcode='42501';end if;
  if length(btrim(coalesce(_title,''))) not between 1 and 180 or length(btrim(coalesce(_body,''))) not between 1 and 12000 then raise exception 'Enter a title and message (maximum 12,000 characters).';end if;
  if _audience_type not in ('global','batch','session','individual') or _priority not in ('normal','important','urgent') or _publication_status not in ('draft','scheduled','published') then raise exception 'Invalid message settings.';end if;
  if _publication_status='scheduled' and (_scheduled_at is null or _scheduled_at<=now()) then raise exception 'Choose a future schedule time.';end if;
  if _expires_at is not null and _expires_at<=coalesce(_scheduled_at,now()) then raise exception 'Expiry must be after publication.';end if;
  if (_attachment_url is not null and _attachment_url !~ '^https://') or (_image_url is not null and _image_url !~ '^https://') then raise exception 'Attachments and images must use HTTPS URLs.';end if;
  v_is_admin:=public.is_admin();v_growth:=public.has_role('community_growth'::public.app_role);v_facilitator:=public.has_role('facilitator'::public.app_role);v_finance:=public.has_role('finance'::public.app_role);
  if _audience_type='global' and not(v_is_admin or v_growth) then raise exception 'Only administrators or Community/Growth can publish global messages.' using errcode='42501';end if;
  if _audience_type='batch' and not(v_is_admin or v_growth or (v_facilitator and exists(select 1 from public.batches b where b.batch_id=_batch_id and b.facilitator_user_id=v_actor))) then raise exception 'You are not authorized to message this batch.' using errcode='42501';end if;
  if _audience_type='session' and not(v_is_admin or v_growth or (v_facilitator and exists(select 1 from public.sessions s where s.session_id=_session_id and s.facilitator_user_id=v_actor))) then raise exception 'You are not authorized to message this session.' using errcode='42501';end if;
  if _audience_type='individual' and not(v_is_admin or v_growth or v_finance or (v_facilitator and exists(
    select 1 from public.participant_batch_assignments a join public.batches b on b.batch_id=a.batch_id
    where a.participant_id=_participant_id and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date) and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date) and b.facilitator_user_id=v_actor
  ))) then raise exception 'You are not authorized to message this participant.' using errcode='42501';end if;
  if _audience_type='batch' and not exists(select 1 from public.batches where batch_id=_batch_id) then raise exception 'Choose a valid batch.';end if;
  if _audience_type='session' and not exists(select 1 from public.sessions where session_id=_session_id) then raise exception 'Choose a valid session.';end if;
  if _audience_type='individual' and not exists(select 1 from public.participants where participant_id=_participant_id and registration_status='active' and administrative_status='active') then raise exception 'Choose an active participant.';end if;
  if _message_id is null then
    insert into public.community_messages(title,body,audience_type,batch_id,session_id,participant_id,sender_id,priority,publication_status,is_pinned,allow_replies,scheduled_at,published_at,expires_at,attachment_url,image_url)
    values(btrim(_title),btrim(_body),_audience_type,_batch_id,_session_id,_participant_id,v_actor,_priority,
      case when _publication_status='published' then 'published' when _publication_status='scheduled' and _scheduled_at<=now() then 'published' else _publication_status end,
      _is_pinned,_allow_replies,case when _publication_status='scheduled' then _scheduled_at else null end,
      case when _publication_status='published' or (_publication_status='scheduled' and _scheduled_at<=now()) then now() else null end,_expires_at,nullif(btrim(coalesce(_attachment_url,'')),''),nullif(btrim(coalesce(_image_url,'')),'')) returning message_id into v_id;
    insert into public.community_message_activity_logs(message_id,action,actor_id,details) values(v_id,'created',v_actor,jsonb_build_object('status',_publication_status,'audience',_audience_type));
  else
    select * into v_existing from public.community_messages where message_id=_message_id for update;
    if not found then raise exception 'Message not found.' using errcode='P0002';end if;
    if not(v_is_admin or v_growth or v_existing.sender_id=v_actor) then raise exception 'You cannot edit this message.' using errcode='42501';end if;
    if v_existing.publication_status in ('archived','cancelled') then raise exception 'Archived or cancelled messages cannot be edited.';end if;
    if v_existing.publication_status='published' and (v_existing.audience_type<>_audience_type or v_existing.batch_id is distinct from _batch_id or v_existing.session_id is distinct from _session_id or v_existing.participant_id is distinct from _participant_id) then raise exception 'The audience of a published message cannot be changed.';end if;
    if v_existing.publication_status='published' then
      insert into public.community_message_versions(message_id,title,body,priority,edited_by) values(v_existing.message_id,v_existing.title,v_existing.body,v_existing.priority,v_actor);
    end if;
    update public.community_messages set title=btrim(_title),body=btrim(_body),audience_type=_audience_type,batch_id=_batch_id,session_id=_session_id,participant_id=_participant_id,priority=_priority,
      publication_status=case when _publication_status='scheduled' and _scheduled_at<=now() then 'published' else _publication_status end,
      is_pinned=_is_pinned,allow_replies=_allow_replies,scheduled_at=case when _publication_status='scheduled' then _scheduled_at else null end,
      published_at=case when v_existing.published_at is not null then v_existing.published_at when _publication_status='published' or (_publication_status='scheduled' and _scheduled_at<=now()) then now() else null end,
      expires_at=_expires_at,attachment_url=nullif(btrim(coalesce(_attachment_url,'')),''),image_url=nullif(btrim(coalesce(_image_url,'')),''),updated_at=now()
      where message_id=_message_id returning message_id into v_id;
    insert into public.community_message_activity_logs(message_id,action,actor_id,details) values(v_id,case when v_existing.publication_status='published' then 'edited_published' else 'updated' end,v_actor,jsonb_build_object('status',_publication_status));
  end if;
  if exists(select 1 from public.community_messages where message_id=v_id and publication_status='published') and not exists(select 1 from public.community_message_recipients where message_id=v_id) then
    select public.community_insert_recipients(v_id,coalesce((select published_at from public.community_messages where message_id=v_id),now())) into v_recipients;
  end if;
  return v_id;
end;
$$;

create or replace function public.transition_community_message(_message_id uuid,_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_message public.community_messages%rowtype;
begin
  if not(public.is_admin() or public.has_role('community_growth'::public.app_role) or public.has_role('facilitator'::public.app_role)) then raise exception 'Team access required.' using errcode='42501';end if;
  select * into v_message from public.community_messages where message_id=_message_id for update;if not found then return false;end if;
  if not(public.is_admin() or public.has_role('community_growth'::public.app_role) or v_message.sender_id=auth.uid()) then raise exception 'You cannot manage this message.' using errcode='42501';end if;
  if _action='archive' then update public.community_messages set publication_status='archived',updated_at=now() where message_id=_message_id;
  elsif _action='cancel' and v_message.publication_status='scheduled' then update public.community_messages set publication_status='cancelled',updated_at=now() where message_id=_message_id;
  elsif _action='publish' and v_message.publication_status in ('draft','scheduled') then
    update public.community_messages set publication_status='published',published_at=now(),scheduled_at=null,updated_at=now() where message_id=_message_id;
    perform public.community_insert_recipients(_message_id,now());
  elsif _action='pin' or _action='unpin' then update public.community_messages set is_pinned=(_action='pin'),updated_at=now() where message_id=_message_id;
  else raise exception 'This message action is not allowed.';end if;
  insert into public.community_message_activity_logs(message_id,action,actor_id) values(_message_id,_action,auth.uid());
  return true;
end;
$$;

create or replace function public.get_community_recipient_estimate(_audience_type text,_batch_id uuid default null,_session_id uuid default null,_participant_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not(public.is_admin() or public.has_role('community_growth'::public.app_role) or public.has_role('facilitator'::public.app_role) or public.has_role('finance'::public.app_role)) then raise exception 'Team access required.' using errcode='42501';end if;
  if _audience_type='global' and not(public.is_admin() or public.has_role('community_growth'::public.app_role)) then raise exception 'Global audience estimates require Community/Growth or administrator access.' using errcode='42501';end if;
  if _audience_type='batch' and not(public.is_admin() or public.has_role('community_growth'::public.app_role) or (public.has_role('facilitator'::public.app_role) and exists(select 1 from public.batches b where b.batch_id=_batch_id and b.facilitator_user_id=auth.uid()))) then raise exception 'Not authorized for this batch.' using errcode='42501';end if;
  if _audience_type='session' and not(public.is_admin() or public.has_role('community_growth'::public.app_role) or (public.has_role('facilitator'::public.app_role) and exists(select 1 from public.sessions s where s.session_id=_session_id and s.facilitator_user_id=auth.uid()))) then raise exception 'Not authorized for this session.' using errcode='42501';end if;
  if _audience_type='individual' and not(public.is_admin() or public.has_role('community_growth'::public.app_role) or public.has_role('finance'::public.app_role) or (public.has_role('facilitator'::public.app_role) and exists(select 1 from public.participant_batch_assignments a join public.batches b on b.batch_id=a.batch_id where a.participant_id=_participant_id and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date) and b.facilitator_user_id=auth.uid()))) then raise exception 'Not authorized for this participant.' using errcode='42501';end if;
  if _audience_type='global' then select count(distinct p.participant_id) into v_count from public.participants p where p.registration_status='active' and p.administrative_status='active' and exists(select 1 from public.memberships m where m.participant_id=p.participant_id and m.status='active' and m.starts_on<=current_date and (m.ends_on is null or m.ends_on>=current_date));
  elsif _audience_type='batch' then select count(distinct p.participant_id) into v_count from public.participants p join public.participant_batch_assignments a on a.participant_id=p.participant_id where a.batch_id=_batch_id and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date) and a.starts_on<=current_date and (a.ends_on is null or a.ends_on>=current_date) and p.registration_status='active' and p.administrative_status='active';
  elsif _audience_type='session' then select count(distinct sp.participant_id) into v_count from public.session_participants sp join public.participants p on p.participant_id=sp.participant_id where sp.session_id=_session_id and sp.roster_status in ('expected','completed') and p.registration_status='active' and p.administrative_status='active';
  elsif _audience_type='individual' then select count(*) into v_count from public.participants where participant_id=_participant_id and registration_status='active' and administrative_status='active';
  else raise exception 'Invalid audience type.';end if;
  return coalesce(v_count,0);
end;
$$;

create or replace function public.mark_community_message_read(_message_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_participant uuid;
begin
  select participant_id into v_participant from public.participants where auth_user_id=auth.uid() and registration_status='active' and administrative_status='active';
  if v_participant is null then raise exception 'Active member account required.' using errcode='42501';end if;
  update public.community_message_recipients r set read_at=coalesce(read_at,now()),delivery_status='read'
  from public.community_messages m where r.message_id=m.message_id and r.message_id=_message_id and r.participant_id=v_participant
    and m.publication_status in ('published','archived') and (m.expires_at is null or m.expires_at>now());
  return found;
end;
$$;

create or replace function public.get_my_community_unread_count()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_participant uuid;v_count integer;
begin
  perform public.publish_due_community_messages();
  select participant_id into v_participant from public.participants where auth_user_id=auth.uid() and registration_status='active' and administrative_status='active';
  select count(*) into v_count from public.community_message_recipients r join public.community_messages m on m.message_id=r.message_id
   where r.participant_id=v_participant and r.read_at is null and r.delivery_status in ('delivered','read') and m.publication_status in ('published','archived') and (m.expires_at is null or m.expires_at>now());
  return coalesce(v_count,0);
end;
$$;

create or replace function public.reply_to_community_message(_message_id uuid,_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_participant uuid;v_id uuid;
begin
  select participant_id into v_participant from public.participants where auth_user_id=auth.uid() and registration_status='active' and administrative_status='active';
  if v_participant is null or length(btrim(coalesce(_body,''))) not between 1 and 4000 then raise exception 'A valid active account and reply are required.';end if;
  if not exists(select 1 from public.community_messages m join public.community_message_recipients r on r.message_id=m.message_id where m.message_id=_message_id and m.allow_replies and r.participant_id=v_participant and m.publication_status in ('published','archived')) then raise exception 'Replies are not enabled for this message.' using errcode='42501';end if;
  insert into public.community_message_replies(message_id,participant_id,author_id,body) values(_message_id,v_participant,auth.uid(),btrim(_body)) returning reply_id into v_id;
  insert into public.community_message_activity_logs(message_id,action,actor_id,details) values(_message_id,'reply_received',auth.uid(),jsonb_build_object('participant_id',v_participant));
  return v_id;
end;
$$;

revoke all on function public.community_insert_recipients(uuid,timestamptz) from public,anon,authenticated;
revoke all on function public.publish_due_community_messages() from public,anon;
revoke all on function public.save_community_message(uuid,text,text,text,uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,text,boolean,boolean) from public,anon;
revoke all on function public.transition_community_message(uuid,text) from public,anon;
revoke all on function public.get_community_recipient_estimate(text,uuid,uuid,uuid) from public,anon;
revoke all on function public.mark_community_message_read(uuid) from public,anon;
revoke all on function public.get_my_community_unread_count() from public,anon;
revoke all on function public.reply_to_community_message(uuid,text) from public,anon;
grant execute on function public.publish_due_community_messages() to authenticated,service_role;
grant execute on function public.save_community_message(uuid,text,text,text,uuid,uuid,uuid,text,text,timestamptz,timestamptz,text,text,boolean,boolean) to authenticated;
grant execute on function public.transition_community_message(uuid,text) to authenticated;
grant execute on function public.get_community_recipient_estimate(text,uuid,uuid,uuid) to authenticated;
grant execute on function public.mark_community_message_read(uuid) to authenticated;
grant execute on function public.get_my_community_unread_count() to authenticated;
grant execute on function public.reply_to_community_message(uuid,text) to authenticated;

-- Supabase projects commonly provide pg_cron. When available, publish on time
-- even if nobody is currently signed in; request-time calls remain a fallback.
do $$
begin
  if exists(select 1 from pg_catalog.pg_namespace where nspname='cron') then
    perform cron.schedule('umr-publish-community-messages','* * * * *','select public.publish_due_community_messages()');
  end if;
exception when others then
  raise notice 'Community schedule polling was not installed by pg_cron; request-time publication remains enabled. Configure a trusted scheduler to call publish_due_community_messages() every minute.';
end;
$$;
