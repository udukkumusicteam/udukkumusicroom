-- Central, versioned settings store. Sensitive settings are never exposed to members.
create table if not exists public.platform_settings (
  setting_key text primary key,
  setting_value jsonb not null default '{}'::jsonb,
  effective_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0)
);
create table if not exists public.platform_setting_schedules (
  schedule_id uuid primary key default gen_random_uuid(),
  setting_key text not null,
  setting_value jsonb not null,
  effective_at timestamptz not null,
  changed_by uuid references auth.users(id) on delete set null,
  reason text not null default '',
  version integer not null,
  schedule_status text not null default 'pending' check(schedule_status in ('pending','activated','superseded')),
  created_at timestamptz not null default now(),
  unique(setting_key,version)
);
create index if not exists platform_setting_schedules_due_idx on public.platform_setting_schedules(effective_at) where schedule_status='pending';
create table if not exists public.platform_setting_versions (
  version_id uuid primary key default gen_random_uuid(),
  setting_key text not null,
  setting_value jsonb not null,
  effective_at timestamptz not null,
  changed_by uuid references auth.users(id) on delete set null,
  reason text not null default '',
  version integer not null,
  created_at timestamptz not null default now(),
  unique(setting_key,version)
);
create table if not exists public.platform_activity_logs (
  activity_id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  module text not null,
  record_id text,
  previous_value jsonb,
  new_value jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists platform_activity_logs_created_idx on public.platform_activity_logs(created_at desc);
create index if not exists platform_activity_logs_module_idx on public.platform_activity_logs(module,created_at desc);
alter table public.platform_settings enable row level security;
alter table public.platform_setting_versions enable row level security;
alter table public.platform_setting_schedules enable row level security;
alter table public.platform_activity_logs enable row level security;
revoke all on public.platform_settings,public.platform_setting_versions,public.platform_setting_schedules,public.platform_activity_logs from anon,authenticated;
grant select on public.platform_settings,public.platform_setting_versions,public.platform_setting_schedules,public.platform_activity_logs to authenticated;
create policy platform_settings_admin_read on public.platform_settings for select to authenticated using (public.is_admin());
create policy platform_versions_admin_read on public.platform_setting_versions for select to authenticated using (public.is_admin());
create policy platform_schedules_scoped_read on public.platform_setting_schedules for select to authenticated using (
 public.is_admin() or (public.has_role('finance'::public.app_role) and setting_key like 'payment.%') or (public.has_role('community_growth'::public.app_role) and setting_key like 'community.%')
);
create policy platform_activity_admin_read on public.platform_activity_logs for select to authenticated using (public.is_admin());

create or replace function public.activate_due_platform_settings()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_row record;v_old jsonb;v_old_version integer;v_count integer:=0;
begin
 for v_row in select * from public.platform_setting_schedules where schedule_status='pending' and effective_at<=now() order by effective_at,version for update skip locked loop
  select setting_value,version into v_old,v_old_version from public.platform_settings where setting_key=v_row.setting_key for update;
  if v_old is not null then
   insert into public.platform_setting_versions(setting_key,setting_value,effective_at,changed_by,reason,version)
   select setting_key,setting_value,effective_at,updated_by,'Superseded by effective-dated update',version from public.platform_settings where setting_key=v_row.setting_key
   on conflict(setting_key,version) do nothing;
  end if;
  insert into public.platform_settings(setting_key,setting_value,effective_at,updated_by,updated_at,version) values(v_row.setting_key,v_row.setting_value,v_row.effective_at,v_row.changed_by,now(),v_row.version)
  on conflict(setting_key) do update set setting_value=excluded.setting_value,effective_at=excluded.effective_at,updated_by=excluded.updated_by,updated_at=now(),version=excluded.version;
  update public.platform_setting_schedules set schedule_status='activated' where schedule_id=v_row.schedule_id;
  insert into public.platform_activity_logs(actor_id,action,module,record_id,previous_value,new_value,reason) values(v_row.changed_by,'settings_activated',split_part(v_row.setting_key,'.',1),v_row.setting_key,v_old,v_row.setting_value,v_row.reason);
  v_count:=v_count+1;
 end loop;
 return v_count;
end;$$;
create or replace function public.get_platform_settings(_prefix text)
returns setof public.platform_settings language plpgsql security definer set search_path = '' as $$
begin
 if not(public.is_admin() or (public.has_role('finance'::public.app_role) and _prefix='payment') or (public.has_role('community_growth'::public.app_role) and _prefix='community')) then raise exception 'You are not authorized to view this settings section.' using errcode='42501';end if;
 perform public.activate_due_platform_settings();
 if public.is_admin() then return query select * from public.platform_settings where setting_key like _prefix||'.%';
 elsif public.has_role('finance'::public.app_role) and _prefix='payment' then return query select * from public.platform_settings where setting_key like 'payment.%';
 elsif public.has_role('community_growth'::public.app_role) and _prefix='community' then return query select * from public.platform_settings where setting_key like 'community.%';
 else raise exception 'You are not authorized to view this settings section.' using errcode='42501';end if;
end;$$;
create or replace function public.save_platform_setting(_key text,_value jsonb,_effective_at timestamptz default now(),_reason text default '')
returns integer language plpgsql security definer set search_path = '' as $$
declare v_old jsonb;v_version integer;v_current_version integer;v_module text;v_admin boolean:=public.is_admin();v_finance boolean:=public.has_role('finance'::public.app_role);v_growth boolean:=public.has_role('community_growth'::public.app_role);
begin
 if auth.uid() is null then raise exception 'Sign in required.' using errcode='42501';end if;
 if length(btrim(coalesce(_key,'')))=0 or _value is null or jsonb_typeof(_value)<>'object' then raise exception 'Settings must be a named JSON object.';end if;
 v_module:=split_part(_key,'.',1);
 if not v_admin and not (v_finance and v_module='payment') and not (v_growth and v_module='community') then raise exception 'Administrator access is required for these settings.' using errcode='42501';end if;
 if v_module in ('security','team','data','activity','integrations') and not v_admin then raise exception 'Administrator access is required for this section.' using errcode='42501';end if;
 if _effective_at is null or _effective_at<now()-interval '1 minute' then raise exception 'Choose a current or future effective date.';end if;
 select setting_value,version into v_old,v_current_version from public.platform_settings where setting_key=_key for update;
 select greatest(coalesce(v_current_version,0),coalesce(max(version),0))+1 into v_version from public.platform_setting_schedules where setting_key=_key;
 if _effective_at>now() then
   update public.platform_setting_schedules set schedule_status='superseded' where setting_key=_key and schedule_status='pending';
   insert into public.platform_setting_schedules(setting_key,setting_value,effective_at,changed_by,reason,version) values(_key,_value,_effective_at,auth.uid(),coalesce(_reason,''),v_version);
   insert into public.platform_activity_logs(actor_id,action,module,record_id,previous_value,new_value,reason) values(auth.uid(),'settings_scheduled',v_module,_key,v_old,_value,nullif(btrim(coalesce(_reason,'')),''));
   return v_version;
 end if;
 update public.platform_setting_schedules set schedule_status='superseded' where setting_key=_key and schedule_status='pending';
 if v_old is not null then
   insert into public.platform_setting_versions(setting_key,setting_value,effective_at,changed_by,reason,version)
   select setting_key,setting_value,effective_at,updated_by,coalesce(_reason,''),version from public.platform_settings where setting_key=_key
   on conflict(setting_key,version) do nothing;
 end if;
 insert into public.platform_settings(setting_key,setting_value,effective_at,updated_by,updated_at,version) values(_key,_value,_effective_at,auth.uid(),now(),v_version)
 on conflict(setting_key) do update set setting_value=excluded.setting_value,effective_at=excluded.effective_at,updated_by=excluded.updated_by,updated_at=now(),version=excluded.version;
 insert into public.platform_activity_logs(actor_id,action,module,record_id,previous_value,new_value,reason) values(auth.uid(),'settings_updated',v_module,_key,v_old,_value,nullif(btrim(coalesce(_reason,'')),''));
 return v_version;
end;$$;
create or replace function public.get_platform_setting_history(_key text default null)
returns setof public.platform_setting_versions language sql stable security definer set search_path = '' as $$
 select * from public.platform_setting_versions where public.is_admin() and (_key is null or setting_key=_key) order by created_at desc limit 500;
$$;
create or replace function public.get_platform_activity(_module text default null,_limit integer default 100)
returns setof public.platform_activity_logs language sql stable security definer set search_path = '' as $$
 select * from public.platform_activity_logs where public.is_admin() and (_module is null or module=_module) order by created_at desc limit greatest(1,least(coalesce(_limit,100),500));
$$;
revoke all on function public.activate_due_platform_settings() from public,anon,authenticated;
revoke all on function public.get_platform_settings(text) from public,anon;
revoke all on function public.save_platform_setting(text,jsonb,timestamptz,text) from public,anon;
revoke all on function public.get_platform_setting_history(text) from public,anon;
revoke all on function public.get_platform_activity(text,integer) from public,anon;
grant execute on function public.get_platform_settings(text) to authenticated;
grant execute on function public.save_platform_setting(text,jsonb,timestamptz,text) to authenticated;
grant execute on function public.get_platform_setting_history(text) to authenticated;
grant execute on function public.get_platform_activity(text,integer) to authenticated;

-- If pg_cron is enabled, scheduled effective dates activate without a user request.
do $$ begin
 if exists(select 1 from pg_catalog.pg_namespace where nspname='cron') then
  perform cron.schedule('umr-activate-platform-settings','* * * * *','select public.activate_due_platform_settings()');
 end if;
exception when others then raise notice 'Settings activation cron was not installed; due settings activate on the next settings read. Configure a trusted scheduler for unattended activation.';
end $$;
