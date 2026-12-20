-- The generic FK walk can give rows the same traversal depth when both a
-- dependent record and its membership reference the participant. Remove these
-- direct membership children first so the historical membership rows can be
-- erased without violating their RESTRICT foreign keys.
alter function public.delete_participant_completely(uuid,text)
  rename to delete_participant_completely_v1;
revoke all on function public.delete_participant_completely_v1(uuid,text) from public,anon,authenticated;

create or replace function public.delete_participant_completely(_participant_id uuid, _confirmation_code text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;
  select p.participant_code into v_code
  from public.participants p
  where p.participant_id=_participant_id
  for update;
  if v_code is null then
    raise exception 'Participant was not found.' using errcode='P0002';
  end if;
  if btrim(coalesce(_confirmation_code,'')) <> v_code then
    raise exception 'Confirmation code does not match the participant ID.' using errcode='22023';
  end if;

  delete from public.membership_cancellations where participant_id=_participant_id;
  delete from public.membership_pauses where participant_id=_participant_id;

  return public.delete_participant_completely_v1(_participant_id,_confirmation_code);
end;
$$;
revoke all on function public.delete_participant_completely(uuid,text) from public,anon;
grant execute on function public.delete_participant_completely(uuid,text) to authenticated;
