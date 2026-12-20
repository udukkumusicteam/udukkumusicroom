-- Auth account deletion unlinks the login from its canonical participant record.
-- That is not a participant-status transition and must not be rejected by the team-only guard.
create or replace function public.guard_participant_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_admin() and (
    (tg_op='INSERT' and (new.registration_status in ('active','archived')
      or new.administrative_status='inactive' or new.flexible_arrangement_approved
      or new.active_exception_approved_by is not null or new.active_exception_approved_at is not null))
    or (tg_op='UPDATE' and (
      (new.registration_status is distinct from old.registration_status and new.registration_status in ('active','archived'))
      or (new.administrative_status is distinct from old.administrative_status and new.administrative_status='inactive')
      or (new.flexible_arrangement_approved is distinct from old.flexible_arrangement_approved and new.flexible_arrangement_approved)
      or (new.active_exception_approved_by is distinct from old.active_exception_approved_by and new.active_exception_approved_by is not null)
      or (new.active_exception_approved_at is distinct from old.active_exception_approved_at and new.active_exception_approved_at is not null)
    ))
  ) then
    raise exception 'Only an administrator can activate/archive/deactivate participants or approve exceptions.' using errcode='42501';
  end if;

  if tg_op='UPDATE' and new.auth_user_id is distinct from old.auth_user_id
    and current_setting('app.participant_link_authorized',true) is distinct from 'true'
    and not public.is_admin() then
    raise exception 'Only an administrator can link a participant account.' using errcode='42501';
  end if;

  if new.registration_status='active'
    and (tg_op='INSERT' or new.registration_status is distinct from old.registration_status)
    and not public.is_admin() then
    raise exception 'Only an administrator can activate a participant.' using errcode='42501';
  end if;
  if new.registration_status='active'
    and (tg_op='INSERT' or new.registration_status is distinct from old.registration_status)
    and not public.participant_activation_ready(new.participant_id) then
    raise exception 'Participant activation requirements are not complete.' using errcode='23514';
  end if;
  return new;
end;
$$;

-- The FK is still retained as a fallback; explicitly unlink first so its referential action
-- does not invoke unrelated participant activation/archive checks during Auth deletion.
create or replace function public.anonymize_deleted_auth_profile()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_link_setting text;
begin
  update public.profiles
     set email=null,full_name='Deleted account',phone=null,avatar_url=null,
         instrument_or_style=null,experience_level=null,practice_goals=null,profile_notes=null,
         updated_at=now()
   where user_id=old.id;

  v_link_setting:=current_setting('app.participant_link_authorized',true);
  perform set_config('app.participant_link_authorized','true',true);
  update public.participants set auth_user_id=null,updated_at=now()
   where auth_user_id=old.id;
  perform set_config('app.participant_link_authorized',coalesce(nullif(v_link_setting,''),'false'),true);
  return old;
end;
$$;

comment on function public.guard_participant_status() is
'Blocks unauthorized participant lifecycle transitions; permits unrelated updates to already-active participants.';
comment on function public.anonymize_deleted_auth_profile() is
'Anonymizes profile identity and safely unlinks the participant login while retaining business history when an Auth user is deleted.';
