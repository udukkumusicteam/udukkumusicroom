-- Extended administrator-managed member details and manual Google Meet link assignments.
-- Does not create Meet rooms or verify attendance. Admins must paste links created in Google Meet.

-- profile_notes is an administrator-maintained field; other profile columns continue to follow
-- the existing self/admin RLS policy. Prevent non-admin users changing the internal note.
create or replace function public.guard_profile_notes_admin_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.profile_notes is distinct from old.profile_notes and not public.is_admin() then
    raise exception 'Only an administrator may change profile notes.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_notes_admin_only
  before update on public.profiles
  for each row execute function public.guard_profile_notes_admin_only();

grant update (profile_notes) on public.profiles to authenticated;

-- Admin-managed subscription metadata. No payment or eligibility decision is implied.
grant insert, update on public.subscriptions to authenticated;
create policy subscriptions_admin_insert
  on public.subscriptions for insert to authenticated
  with check (public.is_admin());
create policy subscriptions_admin_update
  on public.subscriptions for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create table if not exists public.member_meeting_links (
  member_meeting_link_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  provider text not null default 'google_meet' check (length(btrim(provider)) > 0),
  provider_meeting_id text,
  join_url text not null check (join_url ~ '^https://meet[.]google[.]com/'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists public.participant_session_meetings (
  participant_session_meeting_id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  provider text not null default 'google_meet' check (length(btrim(provider)) > 0),
  provider_meeting_id text,
  join_url text not null check (join_url ~ '^https://meet[.]google[.]com/'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, user_id)
);

create index if not exists participant_session_meetings_user_idx
  on public.participant_session_meetings (user_id, session_id);

create trigger member_meeting_links_updated_at
  before update on public.member_meeting_links
  for each row execute function public.set_updated_at();
create trigger participant_session_meetings_updated_at
  before update on public.participant_session_meetings
  for each row execute function public.set_updated_at();

alter table public.member_meeting_links enable row level security;
alter table public.participant_session_meetings enable row level security;
revoke all on public.member_meeting_links, public.participant_session_meetings from anon, authenticated;
grant select, insert, update, delete on public.member_meeting_links, public.participant_session_meetings to authenticated;

create policy member_meeting_links_read_scoped
  on public.member_meeting_links for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin() or public.is_assigned_facilitator_for_user(user_id));
create policy member_meeting_links_admin_manage
  on public.member_meeting_links for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy participant_session_meetings_read_scoped
  on public.participant_session_meetings for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin() or (
    public.has_role('facilitator'::public.app_role) and exists (
      select 1 from public.sessions s
      where s.session_id = participant_session_meetings.session_id
        and public.can_access_session(s.session_id)
    )
  ));
create policy participant_session_meetings_admin_manage
  on public.participant_session_meetings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create trigger subscriptions_audit
  after insert or update or delete on public.subscriptions
  for each row execute function public.audit_sensitive_row('subscription_id');
create trigger batch_members_audit
  after insert or update or delete on public.batch_members
  for each row execute function public.audit_sensitive_row('batch_member_id');
create trigger member_meeting_links_audit
  after insert or update or delete on public.member_meeting_links
  for each row execute function public.audit_sensitive_row('member_meeting_link_id');
create trigger participant_session_meetings_audit
  after insert or update or delete on public.participant_session_meetings
  for each row execute function public.audit_sensitive_row('participant_session_meeting_id');

comment on table public.member_meeting_links is
  'An optional member-specific reusable Google Meet URL. It is manually supplied; it does not prove attendance.';
comment on table public.participant_session_meetings is
  'Optional member/session-specific Google Meet URLs. These take precedence over a member default or shared session URL; links are manually supplied.';
