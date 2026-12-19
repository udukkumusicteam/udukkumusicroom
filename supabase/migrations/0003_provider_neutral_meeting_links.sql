-- Provider-neutral meeting links for scheduled sessions.
-- Additive migration: retain the historical Zoom tables for rollback/audit; do not rerun 0001/0002.

create table if not exists public.session_meetings (
  session_meeting_id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions(session_id) on delete restrict,
  provider text not null check (length(btrim(provider)) > 0),
  provider_meeting_id text,
  join_url text not null check (join_url ~ '^https?://'),
  host_user_id uuid references public.profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists session_meetings_provider_id_idx
  on public.session_meetings (provider, provider_meeting_id)
  where provider_meeting_id is not null;

create trigger session_meetings_updated_at
  before update on public.session_meetings
  for each row execute function public.set_updated_at();

alter table public.session_meetings enable row level security;
revoke all on public.session_meetings from anon, authenticated;
grant select on public.session_meetings to authenticated;

create policy session_meetings_read_assigned
  on public.session_meetings for select to authenticated
  using (public.can_access_session(session_id));

-- Preserve any existing links without assuming that old rows are Google Meet.
insert into public.session_meetings (session_id, provider, provider_meeting_id, join_url, host_user_id, created_at, updated_at)
select session_id, 'zoom', provider_meeting_id, join_url, host_user_id, created_at, updated_at
from public.zoom_meetings
where join_url ~ '^https?://'
on conflict (session_id) do nothing;

comment on table public.session_meetings is
  'Provider-neutral session meeting links. Browser clients are read-only; trusted server-side workflows own writes.';
comment on column public.session_meetings.provider is
  'Provider identifier (for example google_meet); this is metadata only and does not imply attendance verification.';
comment on column public.session_meetings.join_url is
  'HTTPS/HTTP meeting join URL. A click or link visit is not attendance evidence.';
