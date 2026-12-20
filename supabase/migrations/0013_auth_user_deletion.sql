-- Allow Auth account deletion without cascading away retained attendance, finance, and audit history.
-- Auth-owned role grants are removed. Optional historical actor references are nulled.
-- Profile identity is retained as an anonymized historical row so profile-linked history remains intact.

do $$
declare
  r record;
  v_column text;
  v_constraint text;
begin
  for r in
    select c.conname, c.conrelid::regclass as relation_name, c.conrelid,
           c.confdeltype, a.attname as column_name
    from pg_constraint c
    join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    where c.contype='f' and c.confrelid='auth.users'::regclass
      and n.nspname='public' and array_length(c.conkey,1)=1
  loop
    if r.relation_name='public.profiles'::regclass and r.column_name='user_id' then
      execute format('alter table %s drop constraint %I',r.relation_name,r.conname);
    elsif r.relation_name='public.user_roles'::regclass and r.column_name='user_id' then
      execute format('alter table %s drop constraint %I',r.relation_name,r.conname);
      execute 'alter table public.user_roles add constraint user_roles_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade';
    elsif r.confdeltype in ('r','a') then
      -- Audit actor columns may have been declared NOT NULL. A deleted account must not
      -- prevent retaining or removing the account; NULL means the actor account was deleted.
      execute format('alter table %s alter column %I drop not null',r.relation_name,r.column_name);
      execute format('alter table %s drop constraint %I',r.relation_name,r.conname);
      v_constraint:=r.conname;
      execute format('alter table %s add constraint %I foreign key (%I) references auth.users(id) on delete set null',r.relation_name,v_constraint,r.column_name);
    end if;
  end loop;
end $$;

create or replace function public.anonymize_deleted_auth_profile()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.profiles
     set email=null,full_name='Deleted account',phone=null,avatar_url=null,
         instrument_or_style=null,experience_level=null,practice_goals=null,profile_notes=null,
         updated_at=now()
   where user_id=old.id;
  return old;
end;
$$;

 drop trigger if exists auth_user_anonymize_profile_before_delete on auth.users;
create trigger auth_user_anonymize_profile_before_delete
before delete on auth.users
for each row execute function public.anonymize_deleted_auth_profile();

comment on function public.anonymize_deleted_auth_profile() is
'Anonymizes profile identity while preserving profile-linked attendance, membership, finance, and audit history when an Auth user is deleted.';
