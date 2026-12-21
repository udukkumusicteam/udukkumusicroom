'use server';

import 'server-only';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import {umrDateKey} from '@/lib/format/dates';

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
type Team = { client: NonNullable<Awaited<ReturnType<typeof createClient>>>; userId: string; roles: Set<string> };
export type ParticipantRow = {
  participant_id: string; participant_code: string; auth_user_id: string | null; full_name: string; email: string | null;
  phone: string | null; whatsapp_number: string | null; city: string | null; registration_date: string; registration_status: string;
  administrative_status: string; instrument_or_style: string | null; experience_level: string | null; musical_goals: string | null; returning_after_break: boolean | null; practice_requirements: string | null; enquiry_details: string | null; registration_source: string | null; created_at: string;
};
export type ParticipantListItem = ParticipantRow & {
  currentMembership: null | { membership_id: string; package_id: string; package_name_snapshot: string; status: string; starts_on: string; renews_on: string | null; ends_on: string | null };
  currentBatch: null | { batch_id: string; name: string; facilitator_user_id: string | null; facilitator_name: string | null };
  attendanceThisMonth: number | null; paymentStatus: string | null; cashbackStatus: string | null;
};

async function getTeam(allowed: string[] = ['admin', 'community_growth']): Promise<Result<Team>> {
  const client = await createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) return { ok: false, message: 'Sign in again to manage participants.' };
  const { data: roles, error: roleError } = await client.from('user_roles').select('role').eq('user_id', user.id);
  if (roleError) return { ok: false, message: 'Your team role could not be verified.' };
  const roleSet = new Set((roles ?? []).map(row => String(row.role)));
  if (!allowed.some(role => roleSet.has(role))) return { ok: false, message: 'You do not have permission to manage participants.' };
  return { ok: true, data: { client, userId: user.id, roles: roleSet } };
}

export type ClientSignupApproval={request_id:string;participant_id:string;user_id:string;full_name:string;email:string;requested_at:string};

export async function getPendingClientSignupApprovals():Promise<Result<ClientSignupApproval[]>>{
  const team=await getTeam(['admin']);if(!team.ok)return team;
  const {data,error}=await team.data.client.from('client_account_approval_requests').select('request_id,participant_id,user_id,full_name,email,requested_at').eq('request_status','pending').order('requested_at',{ascending:true});
  if(error)return{ok:false,message:'Signup approval requests could not be loaded. Apply migration 0021.'};
  return{ok:true,data:(data??[]) as ClientSignupApproval[]};
}

export async function reviewClientSignupApproval(requestId:string,decision:'approve'|'reject',note=''):Promise<Result<{reviewed:true}>>{
  const team=await getTeam(['admin']);if(!team.ok)return team;
  if(!isUuid(requestId))return{ok:false,message:'Signup request could not be found.'};
  if(decision==='approve'){
    const {data:request,error:requestError}=await team.data.client.from('client_account_approval_requests').select('user_id').eq('request_id',requestId).eq('request_status','pending').maybeSingle();
    if(requestError||!request)return{ok:false,message:'Pending signup request could not be found.'};
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key)return{ok:false,message:'Account approval is not configured. Contact the portal administrator.'};
    const admin=createAdminClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {error:confirmError}=await admin.auth.admin.updateUserById(request.user_id,{email_confirm:true});
    if(confirmError)return{ok:false,message:'The signup account could not be activated. Please retry or contact the portal administrator.'};
  }
  const {data,error}=await team.data.client.rpc('review_client_account_signup',{_request_id:requestId,_decision:decision,_review_note:note.trim()||null});
  if(error||!data)return{ok:false,message:error?.message??'Signup request could not be reviewed.'};
  revalidatePath('/manage/participants');revalidatePath('/manage');
  return{ok:true,data:{reviewed:true}};
}

export async function getParticipantPermissions(): Promise<Result<{ canAdminister: boolean; canManageBasics: boolean; canFacilitate: boolean }>> {
  const team = await getTeam(['admin','community_growth','facilitator']);
  if (!team.ok) return team;
  return { ok: true, data: { canAdminister: team.data.roles.has('admin'), canManageBasics: team.data.roles.has('admin') || team.data.roles.has('community_growth'), canFacilitate:team.data.roles.has('facilitator') } };
}

export async function getParticipantTimeline(participantId: string): Promise<Result<{ notes:Array<{note_id:string;note:string;note_scope:string;created_at:string}>; communications:Array<{communication_id:string;message_type:string;channel:string;subject:string|null;message_summary:string;message_url:string|null;status:string|null;created_at:string}>; activity:Array<{activity_id:string;action:string;reason:string|null;created_at:string}> }>> {
  const team = await getTeam(['admin','community_growth','facilitator']);
  if (!team.ok) return team;
  if (!isUuid(participantId)) return { ok:false,message:'Participant not found.' };
  const [notes,communications,activity] = await Promise.all([
    team.data.client.from('participant_notes').select('note_id,note,note_scope,created_at').eq('participant_id',participantId).order('created_at',{ascending:false}).limit(50),
    team.data.roles.has('admin')||team.data.roles.has('community_growth')?team.data.client.from('participant_communications').select('communication_id,message_type,channel,subject,message_summary,message_url,status,created_at').eq('participant_id',participantId).order('created_at',{ascending:false}).limit(50):Promise.resolve({data:[],error:null}),
    team.data.roles.has('admin')||team.data.roles.has('community_growth')?team.data.client.from('participant_activity').select('activity_id,action,reason,created_at').eq('participant_id',participantId).order('created_at',{ascending:false}).limit(50):Promise.resolve({data:[],error:null}),
  ]);
  if (notes.error || communications.error || activity.error) return { ok:false,message:'Participant notes or activity history could not be loaded.' };
  return { ok:true,data:{notes:notes.data??[],communications:communications.data??[],activity:activity.data??[]} };
}

export async function addParticipantNote(participantId: string,note: string,noteScope:'internal'|'facilitator'='internal'): Promise<Result<{note_id:string}>> {
  const team = await getTeam(['admin','community_growth','facilitator']);
  if (!team.ok) return team;
  if (!isUuid(participantId) || !note.trim() || note.length>3000) return { ok:false,message:'Enter a note of 1–3,000 characters.' };
  if (team.data.roles.has('facilitator') && !team.data.roles.has('admin') && noteScope!=='facilitator') return { ok:false,message:'Facilitators may add facilitator-scoped notes only.' };
  const {data,error}=await team.data.client.from('participant_notes').insert({participant_id:participantId,note:note.trim(),note_scope:noteScope,created_by:team.data.userId}).select('note_id').single();
  if (error || !data) return {ok:false,message:'The note could not be saved for this participant.'};
  revalidatePath('/manage/participants');
  return {ok:true,data:{note_id:data.note_id}};
}

export async function logParticipantCommunication(input:{participant_id:string;message_type:string;channel:string;subject?:string;message_summary:string;message_url?:string;status?:string}):Promise<Result<{communication_id:string}>> {
  const team=await getTeam();
  if (!team.ok) return team;
  if (!isUuid(input.participant_id)||!input.message_type.trim()||!input.channel.trim()||!input.message_summary.trim()||input.message_summary.length>3000) return {ok:false,message:'Message type, channel, and a summary of at most 3,000 characters are required.'};
  if (input.message_url && !isHttps(input.message_url)) return {ok:false,message:'Communication links must use HTTPS.'};
  const {data,error}=await team.data.client.from('participant_communications').insert({participant_id:input.participant_id,message_type:input.message_type.trim(),channel:input.channel.trim(),subject:clean(input.subject),message_summary:input.message_summary.trim(),message_url:clean(input.message_url),status:clean(input.status),sent_at:null,created_by:team.data.userId}).select('communication_id').single();
  if (error || !data) return {ok:false,message:'The internal communication record could not be saved. No external message was sent.'};
  revalidatePath('/manage/participants');
  return {ok:true,data:{communication_id:data.communication_id}};
}

function isHttps(value:string):boolean { try{return new URL(value).protocol==='https:';}catch{return false;} }

export async function getParticipantPrivateDetails(participantId: string): Promise<Result<{ date_of_birth: string | null; guardian_name: string | null; guardian_contact: string | null }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId)) return { ok: false, message: 'Participant not found.' };
  const { data, error } = await team.data.client.from('participant_private_details').select('date_of_birth,guardian_name,guardian_contact').eq('participant_id',participantId).maybeSingle();
  if (error) return { ok: false, message: 'Protected participant details could not be loaded.' };
  return { ok: true, data: data ?? { date_of_birth:null,guardian_name:null,guardian_contact:null } };
}

export async function saveParticipantPrivateDetails(participantId: string, input: { date_of_birth?: string; guardian_name?: string; guardian_contact?: string }): Promise<Result<{ saved: true }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId) || (input.date_of_birth && !isDate(input.date_of_birth)) || (input.guardian_name?.length ?? 0)>120 || (input.guardian_contact?.length ?? 0)>60) return { ok: false, message: 'Check protected personal details.' };
  const { error } = await team.data.client.from('participant_private_details').upsert({ participant_id:participantId,date_of_birth:input.date_of_birth||null,guardian_name:clean(input.guardian_name),guardian_contact:clean(input.guardian_contact),updated_by:team.data.userId });
  if (error) return { ok: false, message: 'Protected participant details could not be saved.' };
  await team.data.client.from('participant_activity').insert({ participant_id:participantId,action:'protected_details_updated',actor_user_id:team.data.userId });
  revalidatePath('/manage/participants');
  return { ok: true, data: { saved:true } };
}

export async function listCanonicalParticipants(search = ''): Promise<Result<ParticipantListItem[]>> {
  const team = await getTeam(['admin','community_growth','facilitator']);
  if (!team.ok) return team;
  let query = team.data.client.from('participants').select('participant_id,participant_code,auth_user_id,full_name,email,phone,whatsapp_number,city,registration_date,registration_status,administrative_status,instrument_or_style,experience_level,musical_goals,returning_after_break,practice_requirements,enquiry_details,registration_source,created_at').order('created_at', { ascending: false }).limit(500);
  const term = search.trim().replace(/[,%()]/g, ' ');
  if (term) query = query.or(`full_name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%,participant_code.ilike.%${term}%`);
  const { data: participants, error } = await query;
  if (error) {
    return { ok: false, message: 'Participant records could not be loaded. Check migration 0006 and participant access policies.' };
  }
  const ids = (participants ?? []).map(row => row.participant_id);
  if (!ids.length) return { ok: true, data: [] };
  const facilitatorOnly = team.data.roles.has('facilitator') && !team.data.roles.has('admin') && !team.data.roles.has('community_growth');
  const [memberships, assignments] = await Promise.all([
    (facilitatorOnly ? team.data.client.from('facilitator_membership_directory') : team.data.client.from('memberships')).select('membership_id,participant_id,package_id,package_name_snapshot,status,starts_on,renews_on,ends_on').in('participant_id', ids).order('starts_on', { ascending: false }),
    team.data.client.from('participant_batch_assignments').select('participant_id,batch_id,starts_on,ends_on,batches(batch_id,name,facilitator_user_id)').in('participant_id', ids).order('starts_on', { ascending: false }),
  ]);
  if (memberships.error || assignments.error) return { ok: false, message: 'Membership or batch details could not be loaded. Check the migration and RLS policies.' };
  const today = umrDateKey();
  const facilitatorIds = Array.from(new Set((assignments.data ?? []).map(row => { const b = Array.isArray(row.batches) ? row.batches[0] : row.batches; return b?.facilitator_user_id; }).filter((id): id is string => Boolean(id))));
  const facilitatorProfiles = facilitatorIds.length ? await team.data.client.from('team_facilitator_directory').select('user_id,full_name').in('user_id', facilitatorIds) : { data: [], error: null };
  const facilitatorNames = new Map((facilitatorProfiles.data ?? []).map(profile => [profile.user_id, profile.full_name]));
  const attendanceCounts = new Map<string, number>();
  const paymentStatuses = new Map<string, string>();
  const cashbackStatuses = new Map<string, string>();
  if (team.data.roles.has('admin') || team.data.roles.has('facilitator')) {
    const [{ data: attendanceRows, error: attendanceError }, { data: balances, error: balanceError }, { data: cashbackRows, error: cashbackError }] = await Promise.all([
      team.data.client.from('attendance').select('participant_id,session_id,status').in('participant_id', ids),
      team.data.client.from('invoice_balances').select('participant_id,status,amount_due_paise,total_received_paise').in('participant_id', ids),
      team.data.client.from('cashback_items').select('cashback_item_id,participant_id,cashback_run_id,review_required').in('participant_id', ids).order('created_at', { ascending: false }),
    ]);
    if (attendanceError || balanceError || cashbackError) return { ok: false, message: 'Attendance or financial summaries could not be loaded. Verify migration 0006 and administrator access.' };
    const sessionIds = Array.from(new Set((attendanceRows ?? []).map(row => row.session_id)));
    const sessionStarts = sessionIds.length ? await team.data.client.from('sessions').select('session_id,starts_at').in('session_id', sessionIds).gte('starts_at', new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString()) : { data: [], error: null };
    const monthSessionIds = new Set((sessionStarts.data ?? []).map(row => row.session_id));
    for (const row of attendanceRows ?? []) if (row.status === 'valid' && monthSessionIds.has(row.session_id)) attendanceCounts.set(row.participant_id, (attendanceCounts.get(row.participant_id) ?? 0) + 1);
    for (const personId of ids) {
      if (team.data.roles.has('admin')) {
        const invoices = (balances ?? []).filter(row => row.participant_id === personId);
        if (invoices.length) {
          const due = invoices.reduce((sum,row) => sum + Number(row.amount_due_paise ?? 0),0);
          const received = invoices.reduce((sum,row) => sum + Number(row.total_received_paise ?? 0),0);
          paymentStatuses.set(personId, due <= 0 ? 'Paid' : invoices.some(row => row.status === 'overdue') ? 'Overdue' : received > 0 ? 'Partially paid' : 'Due');
        } else paymentStatuses.set(personId,'No invoice');
        const item = (cashbackRows ?? []).find(row => row.participant_id === personId);
        if (item) cashbackStatuses.set(personId, item.review_required ? 'Pending review' : 'Review only');
        else cashbackStatuses.set(personId, 'No calculation');
      }
    }
  }
  const data: ParticipantListItem[] = (participants ?? []).map(person => {
    const membership = (memberships.data ?? []).find(row => row.participant_id === person.participant_id && row.starts_on <= today);
    const assignment = (assignments.data ?? []).find(row => row.participant_id === person.participant_id && row.starts_on <= today && (!row.ends_on || row.ends_on >= today));
    const batch = Array.isArray(assignment?.batches) ? assignment.batches[0] : assignment?.batches;
    const membershipStatus = membership?.status === 'active' && membership.ends_on && membership.ends_on < today ? 'expired' : membership?.status;
    return {
      ...person,
      currentMembership: membership ? { membership_id: membership.membership_id, package_id: membership.package_id, package_name_snapshot: membership.package_name_snapshot, status: membershipStatus ?? membership.status, starts_on: membership.starts_on, renews_on: membership.renews_on, ends_on: membership.ends_on } : null,
      currentBatch: batch ? { batch_id: batch.batch_id, name: batch.name, facilitator_user_id: batch.facilitator_user_id, facilitator_name: facilitatorNames.get(batch.facilitator_user_id ?? '') ?? null } : null,
      attendanceThisMonth: team.data.roles.has('admin') || team.data.roles.has('facilitator') ? attendanceCounts.get(person.participant_id) ?? 0 : null,
      paymentStatus: team.data.roles.has('admin') ? paymentStatuses.get(person.participant_id) ?? 'No invoice' : null,
      cashbackStatus: team.data.roles.has('admin') ? cashbackStatuses.get(person.participant_id) ?? 'No calculation' : null,
    } as ParticipantListItem;
  });
  return { ok: true, data };
}

export type NewParticipant = Pick<ParticipantRow, 'full_name' | 'email' | 'phone' | 'whatsapp_number'> & {
  city?: string; registration_date?: string; instrument_or_style?: string; experience_level?: string;
  musical_goals?: string; returning_after_break?: boolean | null; practice_requirements?: string; enquiry_details?: string;
  registration_source?: string;
};

type LeadCreationResult = Result<{ participant: ParticipantRow; possibleDuplicates: ParticipantRow[]; invitationMessage?: string }> | { ok: false; message: string; possibleDuplicates: ParticipantRow[] };

export async function createParticipantLead(input: NewParticipant, confirmPossibleDuplicate = false, sendInvitation = false): Promise<LeadCreationResult> {
  const team = await getTeam();
  if (!team.ok) return team;
  if (sendInvitation) {
    if (!team.data.roles.has('admin')) return {ok:false,message:'Only administrators can send account invitations.'};
    if (!input.email?.trim()) return {ok:false,message:'Enter an email address before selecting an invitation.'};
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !(process.env.APP_BASE_URL || (process.env.NODE_ENV==='development'?'http://localhost:3000':''))) return {ok:false,message:'Server-only invitation settings are incomplete; no lead was created.'};
  }
  const fullName = (input.full_name ?? '').trim();
  if (!fullName || fullName.length > 120) return { ok: false, message: 'Enter a participant name of 1–120 characters.' };
  const bounded = [input.phone,input.whatsapp_number,input.city,input.instrument_or_style,input.experience_level,input.musical_goals,input.practice_requirements,input.enquiry_details,input.registration_source];
  if (bounded.some(value => (value?.length ?? 0)>1000) || (input.phone?.length??0)>60 || (input.whatsapp_number?.length??0)>60 || (input.city?.length??0)>120 || (input.experience_level?.length??0)>120 || (input.registration_source?.length??0)>120 || (input.email?.length??0)>254) return {ok:false,message:'One or more participant fields exceed the allowed length.'};
  if (input.registration_date && !isDate(input.registration_date)) return {ok:false,message:'Enter a valid registration date.'};
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim() || null;
  const whatsapp = input.whatsapp_number?.trim() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, message: 'Enter a valid email address.' };
  const selectDuplicateFields = 'participant_id,participant_code,auth_user_id,full_name,email,phone,whatsapp_number,city,registration_date,registration_status,administrative_status,instrument_or_style,experience_level,musical_goals,returning_after_break,practice_requirements,enquiry_details,registration_source,created_at';
  let matches: ParticipantRow[] = [];
  if (email) {
    const { data, error } = await team.data.client.from('participants').select(selectDuplicateFields).ilike('email', email).limit(10);
    if (error) return { ok: false, message: 'Duplicate check could not be completed; no record was created.' };
    matches.push(...(data ?? []) as ParticipantRow[]);
  }
  for (const number of [phone, whatsapp].filter((value): value is string => Boolean(value))) {
    const [{ data: phoneMatches, error: phoneError }, { data: whatsappMatches, error: whatsappError }] = await Promise.all([
      team.data.client.from('participants').select(selectDuplicateFields).eq('phone', number).limit(10),
      team.data.client.from('participants').select(selectDuplicateFields).eq('whatsapp_number', number).limit(10),
    ]);
    if (phoneError || whatsappError) return { ok: false, message: 'Duplicate check could not be completed; no record was created.' };
    matches.push(...(phoneMatches ?? []) as ParticipantRow[], ...(whatsappMatches ?? []) as ParticipantRow[]);
  }
  matches = Array.from(new Map(matches.map(row => [row.participant_id,row])).values());
  if (matches.length && !confirmPossibleDuplicate) return { ok: false, message: 'Possible existing participants were found. Review them before creating another record.', possibleDuplicates: matches };
  const { data, error } = await team.data.client.from('participants').insert({
    full_name: fullName, email, phone, whatsapp_number: whatsapp, city: clean(input.city),
    registration_date: input.registration_date || umrDateKey(), registration_status: 'lead',
    instrument_or_style: clean(input.instrument_or_style), experience_level: clean(input.experience_level), musical_goals: clean(input.musical_goals),
    returning_after_break: input.returning_after_break ?? null, practice_requirements: clean(input.practice_requirements),
    enquiry_details: clean(input.enquiry_details), registration_source: clean(input.registration_source), created_by: team.data.userId,
  }).select('participant_id,participant_code,auth_user_id,full_name,email,phone,whatsapp_number,city,registration_date,registration_status,administrative_status,instrument_or_style,experience_level,musical_goals,returning_after_break,practice_requirements,enquiry_details,registration_source,created_at').single();
  if (error || !data) return { ok: false, message: `Participant lead could not be created: ${error?.message ?? 'the database returned no participant row'}${error?.code ? ` (code ${error.code})` : ''}` };
  await team.data.client.from('participant_activity').insert({ participant_id: data.participant_id, action: 'participant_created', after_data: { registration_status: 'lead' }, actor_user_id: team.data.userId });
  let invitationMessage:string|undefined;
  if (sendInvitation) {
    const base=process.env.APP_BASE_URL || (process.env.NODE_ENV==='development'?'http://localhost:3000':'');
    try {
      const admin=createAdminClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
      const redirectBase=base.endsWith('/')?base.slice(0,-1):base;
      const {error:inviteError}=await admin.auth.admin.inviteUserByEmail(data.email!,{data:{full_name:data.full_name,participant_id:data.participant_id},redirectTo:`${redirectBase}/auth/confirm?next=%2Flogin%2Fupdate-password`});
      if (inviteError) invitationMessage=`Lead saved, but the invitation email could not be sent: ${inviteError.message}`;
      else {
        await team.data.client.from('participant_communications').insert({participant_id:data.participant_id,message_type:'account_invitation',channel:'email',subject:'Account invitation',message_summary:'Account invitation sent while creating the participant lead.',status:'sent',sent_at:new Date().toISOString(),created_by:team.data.userId});
        invitationMessage=`Invitation email sent to ${data.email}.`;
      }
    } catch { invitationMessage='Lead saved, but the invitation service could not be reached; you can retry the invitation from the participant profile.'; }
  }
  revalidatePath('/manage/participants');
  return { ok: true, data: { participant: data as ParticipantRow, possibleDuplicates: matches, invitationMessage } };
}

export async function prepareParticipantEnrollment(input: {
  participant_id: string; package_id: string; starts_on: string; ends_on?: string | null; renews_on?: string | null;
  batch_id?: string; flexible_arrangement_reason?: string;
}): Promise<Result<{ membership_id: string; invoice_id: string | null; already_exists: boolean }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(input.participant_id) || !isUuid(input.package_id) || !isDate(input.starts_on) ||
      (input.ends_on && !isDate(input.ends_on)) || (input.renews_on && !isDate(input.renews_on)) ||
      (input.ends_on && input.ends_on < input.starts_on) || (input.renews_on && input.renews_on < input.starts_on) ||
      (input.batch_id && !isUuid(input.batch_id))) return { ok: false, message: 'Check the participant, package, batch, and membership dates.' };
  if (input.starts_on > umrDateKey()) return { ok: false, message: 'Membership start dates must be today or earlier; future-dated enrollment is not available.' };
  if (!input.batch_id && !input.flexible_arrangement_reason?.trim()) return { ok: false, message: 'Select a batch or provide a reason for an administrator-approved flexible arrangement.' };
  const { data, error } = await team.data.client.rpc('prepare_participant_enrollment', {
    _participant_id: input.participant_id, _package_id: input.package_id, _starts_on: input.starts_on,
    _batch_id: input.batch_id || null, _flexible_reason: input.flexible_arrangement_reason?.trim() || null,
    _renews_on: input.renews_on || null, _ends_on: input.ends_on || null,
  });
  if (error) {
    const message = error.code === '22023'
      ? 'Check the enrollment dates. New enrollments must start today or earlier; future-dated starts are not supported here.'
      : error.code === '23514'
        ? error.message
        : `Enrollment could not be saved: ${error.message}`;
    return { ok: false, message };
  }
  if (!data?.membership_id) return { ok: false, message: 'Enrollment could not be saved because the database returned no membership. No partial enrollment was created.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { membership_id: data.membership_id, invoice_id: data.invoice_id ?? null, already_exists: Boolean(data.already_exists) } };
}

export async function configurePackageActivationPayment(packageId:string,requiresPayment:boolean):Promise<Result<{configured:true}>> {
  const team=await getTeam(['admin']);if(!team.ok)return team;
  if(!isUuid(packageId))return {ok:false,message:'Package not found.'};
  const {error}=await team.data.client.from('packages').update({requires_payment_before_activation:requiresPayment,activation_requirement_configured:true}).eq('package_id',packageId);
  if(error)return {ok:false,message:'Package activation requirements could not be saved.'};
  revalidatePath('/manage/participants');
  return {ok:true,data:{configured:true}};
}

export async function getEnrollmentOptions(): Promise<Result<{ packages: Array<{ package_id: string; name: string; code: string; monthly_fee_paise: number; requires_payment_before_activation: boolean; activation_requirement_configured: boolean }>; batches: Array<{ batch_id: string; name: string; active: boolean; capacity: number | null }> }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  const [packages, batches] = await Promise.all([
    team.data.client.from('packages').select('package_id,name,code,monthly_fee_paise,requires_payment_before_activation,activation_requirement_configured').eq('active', true).order('name'),
    team.data.client.from('batches').select('batch_id,name,active,capacity').eq('active', true).order('name'),
  ]);
  if (packages.error || batches.error) return { ok: false, message: 'Enrollment options could not be loaded.' };
  return { ok: true, data: { packages: packages.data ?? [], batches: batches.data ?? [] } };
}

export async function updateCanonicalParticipant(input: Pick<NewParticipant, 'full_name'|'email'|'phone'|'whatsapp_number'|'city'|'instrument_or_style'|'experience_level'|'musical_goals'|'returning_after_break'|'practice_requirements'|'enquiry_details'|'registration_source'> & { participant_id: string }): Promise<Result<ParticipantRow>> {
  const team = await getTeam();
  if (!team.ok) return team;
  if (!isUuid(input.participant_id) || !input.full_name?.trim() || input.full_name.length>120) return { ok: false, message: 'A participant ID and name of 1–120 characters are required.' };
  if ((input.phone?.length??0)>60||(input.whatsapp_number?.length??0)>60||(input.city?.length??0)>120||(input.experience_level?.length??0)>120||(input.registration_source?.length??0)>120||[input.musical_goals,input.practice_requirements,input.enquiry_details,input.instrument_or_style].some(value=>(value?.length??0)>1000)) return {ok:false,message:'One or more participant fields exceed the allowed length.'};
  const email = input.email?.trim().toLowerCase() || null;
  if (email && (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return { ok: false, message: 'Enter a valid email address.' };
  const { data, error } = await team.data.client.from('participants').update({
    full_name: input.full_name.trim(), email, phone: clean(input.phone), whatsapp_number: clean(input.whatsapp_number), city: clean(input.city),
    instrument_or_style: clean(input.instrument_or_style), experience_level: clean(input.experience_level), musical_goals: clean(input.musical_goals),
    returning_after_break: input.returning_after_break ?? null, practice_requirements: clean(input.practice_requirements),
    enquiry_details: clean(input.enquiry_details), registration_source: clean(input.registration_source),
  }).eq('participant_id', input.participant_id).select('participant_id,participant_code,auth_user_id,full_name,email,phone,whatsapp_number,city,registration_date,registration_status,administrative_status,instrument_or_style,experience_level,musical_goals,returning_after_break,practice_requirements,enquiry_details,registration_source,created_at').maybeSingle();
  if (error || !data) return { ok: false, message: 'Participant details could not be saved.' };
  await team.data.client.from('participant_activity').insert({ participant_id: input.participant_id, action: 'participant_details_updated', actor_user_id: team.data.userId });
  revalidatePath('/manage/participants');
  return { ok: true, data: data as ParticipantRow };
}

export async function completeParticipantOnboarding(participantId: string): Promise<Result<{ active: boolean; message: string }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId)) return { ok: false, message: 'That participant could not be found.' };
  const { error: completionError } = await team.data.client.from('participants').update({ onboarding_completed_at: new Date().toISOString() }).eq('participant_id', participantId);
  if (completionError) return { ok: false, message: 'Onboarding completion could not be recorded.' };
  const { data: ready, error: readyError } = await team.data.client.rpc('participant_activation_ready', { _participant_id: participantId });
  if (readyError) return { ok: false, message: 'Onboarding was recorded, but activation requirements could not be checked.' };
  if (!ready) return { ok: true, data: { active: false, message: 'Onboarding is complete, but one or more configurable activation requirements are still unmet.' } };
  const { error } = await team.data.client.from('participants').update({ registration_status: 'active' }).eq('participant_id', participantId);
  if (error) return { ok: false, message: 'Activation was blocked because the participant no longer meets the requirements.' };
  await team.data.client.from('participant_activity').insert({ participant_id: participantId, action: 'participant_activated', actor_user_id: team.data.userId });
  const today=umrDateKey();
  const { data: assignments } = await team.data.client.from('participant_batch_assignments').select('batch_id').eq('participant_id',participantId).lte('starts_on',today).or(`ends_on.is.null,ends_on.gte.${today}`);
  const batchIds=Array.from(new Set((assignments??[]).map(row=>row.batch_id)));
  let rosterSyncFailed=false;
  if(batchIds.length){
    const {data:sessions}=await team.data.client.from('sessions').select('session_id').in('batch_id',batchIds).eq('status','upcoming').gt('starts_at',new Date().toISOString());
    for(const session of sessions??[]){const {error:syncError}=await team.data.client.rpc('sync_session_participant_roster',{_session_id:session.session_id});if(syncError)rosterSyncFailed=true;}
  }
  revalidatePath('/manage/participants');
  return { ok: true, data: { active: true, message: rosterSyncFailed?'Participant is active, but at least one future session roster could not be refreshed. Review Sessions before relying on its attendance list.':'Participant is active and future session rosters were refreshed.' } };
}

export async function setParticipantAdministrativeStatus(participantId: string, status: 'active'|'inactive'|'archived', reason: string): Promise<Result<{ status: string }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId) || !reason.trim()) return { ok: false, message: 'A participant and a reason are required.' };
  const updates = status === 'archived' ? { registration_status: 'archived', archived_at: new Date().toISOString() } : { administrative_status: status };
  const { error } = await team.data.client.from('participants').update(updates).eq('participant_id', participantId);
  if (error) return { ok: false, message: 'Participant status could not be changed.' };
  await team.data.client.from('participant_activity').insert({ participant_id: participantId, action: `participant_${status}`, reason: reason.trim(), actor_user_id: team.data.userId });
  revalidatePath('/manage/participants');
  return { ok: true, data: { status } };
}

export async function pauseParticipantMembership(input: { membership_id: string; pause_start: string; expected_resume?: string; reason: string; internal_notes?: string }): Promise<Result<{ pause_id: string }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(input.membership_id) || !isDate(input.pause_start) || (input.expected_resume && !isDate(input.expected_resume)) || (input.expected_resume && input.expected_resume < input.pause_start) || !input.reason.trim()) return { ok: false, message: 'Enter a valid pause start, optional expected resume date, and required reason.' };
  const { data, error } = await team.data.client.rpc('pause_participant_membership', { _membership_id:input.membership_id,_pause_start:input.pause_start,_expected_resume:input.expected_resume||null,_reason:input.reason.trim(),_internal_notes:input.internal_notes?.trim()||null });
  if (error || !data) return { ok: false, message: 'Membership pause could not be recorded. Verify migration 0006 and that the membership is active.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { pause_id:data } };
}

export async function resumeParticipantMembership(membershipId: string): Promise<Result<{ active: boolean }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(membershipId)) return { ok: false, message: 'Membership not found.' };
  const { data, error } = await team.data.client.rpc('resume_participant_membership', { _membership_id:membershipId,_actual_resume:umrDateKey() });
  if (error) return { ok: false, message: 'Membership could not be resumed. Verify there is an open pause and the membership period has not ended.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { active:Boolean(data) } };
}

export async function cancelParticipantMembership(input: { membership_id:string; cancellation_date:string; reason:string; requested_by:string; effective_date:string }): Promise<Result<{ cancellation_id:string }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(input.membership_id) || !isDate(input.cancellation_date) || !isDate(input.effective_date) || !input.reason.trim() || !input.requested_by.trim()) return { ok:false,message:'Cancellation date, reason, requester, and effective date are required.' };
  const { data,error } = await team.data.client.rpc('cancel_participant_membership',{_membership_id:input.membership_id,_cancellation_date:input.cancellation_date,_reason:input.reason.trim(),_requested_by:input.requested_by.trim(),_effective_date:input.effective_date});
  if (error || !data) return { ok:false,message:'Membership cancellation could not be recorded.' };
  revalidatePath('/manage/participants');
  return { ok:true,data:{cancellation_id:data} };
}

export async function deleteParticipantLoginAccount(participantId: string): Promise<Result<{ deleted: true }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId)) return { ok:false,message:'That participant could not be found.' };
  const { data: participant, error } = await team.data.client.from('participants').select('participant_id,auth_user_id,full_name,participant_code').eq('participant_id',participantId).maybeSingle();
  if (error || !participant) return { ok:false,message:'Participant record could not be loaded.' };
  if (!participant.auth_user_id) return { ok:false,message:'This participant has no linked login account.' };
  if (participant.auth_user_id===team.data.userId) return { ok:false,message:'You cannot delete your own team login from participant management.' };
  const { data: targetRoles, error: roleError } = await team.data.client.from('user_roles').select('role').eq('user_id',participant.auth_user_id);
  if (roleError) return { ok:false,message:'The linked account roles could not be verified.' };
  const roles = new Set((targetRoles??[]).map(row=>String(row.role)));
  if (!roles.has('member') || ['admin','finance','facilitator'].some(role=>roles.has(role))) {
    return { ok:false,message:'This action is limited to member-only login accounts. Team accounts must be managed separately.' };
  }
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { ok:false,message:'Account deletion needs the server-only Supabase service key configured by the administrator.' };
  try {
    const admin=createAdminClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    const {error:deleteError}=await admin.auth.admin.deleteUser(participant.auth_user_id);
    if(deleteError) return {ok:false,message:'Supabase could not delete the login account. The participant record and its history were not deleted.'};
    await team.data.client.from('participant_activity').insert({participant_id:participant.participant_id,action:'participant_login_account_deleted',reason:'Member login account deleted by an administrator; participant and business history retained.',actor_user_id:team.data.userId});
    revalidatePath('/manage/participants');
    revalidatePath('/room');
    return {ok:true,data:{deleted:true}};
  } catch {
    return {ok:false,message:'The account deletion service could not be reached.'};
  }
}

export async function deleteParticipantCompletely(participantId: string, confirmationCode: string): Promise<Result<{ deleted: true }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId) || !confirmationCode.trim()) return { ok:false,message:'Participant and exact confirmation code are required.' };
  const { data: participant, error } = await team.data.client.from('participants').select('participant_id,participant_code,auth_user_id').eq('participant_id',participantId).maybeSingle();
  if (error || !participant) return { ok:false,message:'Participant record could not be loaded.' };
  if (confirmationCode.trim() !== participant.participant_code) return { ok:false,message:'Confirmation code does not match this participant.' };

  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return { ok:false,message:'Complete deletion requires the server-only Supabase service key.' };
  const admin=createAdminClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});

  if (participant.auth_user_id) {
    if (participant.auth_user_id===team.data.userId) return {ok:false,message:'You cannot delete your own team account.'};
    const { data: targetRoles, error: roleError } = await team.data.client.from('user_roles').select('role').eq('user_id',participant.auth_user_id);
    if (roleError) return {ok:false,message:'The linked account roles could not be verified.'};
    const roles=new Set((targetRoles??[]).map(row=>String(row.role)));
    if (!roles.has('member') || ['admin','finance','facilitator'].some(role=>roles.has(role))) return {ok:false,message:'This destructive action is limited to member-only login accounts.'};

    // Payment proof objects are private and stored under the member's Auth UUID.
    // Remove files first; fail closed if storage cannot confirm the listing.
    const paths:string[]=[];
    const walk=async(folder:string):Promise<string|null>=>{
      const {data,error:listError}=await admin.storage.from('payment-proofs').list(folder,{limit:1000});
      if(listError)return listError.message;
      for(const entry of data??[]){const path=folder?`${folder}/${entry.name}`:entry.name;if(entry.id)paths.push(path);else{const nestedError=await walk(path);if(nestedError)return nestedError}}
      return null;
    };
    const storageError=await walk(participant.auth_user_id);
    if(storageError)return {ok:false,message:`Could not verify the participant's private payment-proof files: ${storageError}`};
    for(let i=0;i<paths.length;i+=100){const {error:removeError}=await admin.storage.from('payment-proofs').remove(paths.slice(i,i+100));if(removeError)return {ok:false,message:`Could not remove private payment-proof files: ${removeError.message}`}}

    const {error:authError}=await admin.auth.admin.deleteUser(participant.auth_user_id);
    if(authError)return {ok:false,message:`Login account could not be removed; participant database records were left untouched. ${authError.message}`};
  }

  const {error:purgeError}=await team.data.client.rpc('delete_participant_completely',{_participant_id:participantId,_confirmation_code:confirmationCode.trim()});
  if(purgeError)return {ok:false,message:`The login (if linked) may already be removed, but participant database records remain because the purge failed: ${purgeError.message}. Retry this action to finish.`};
  revalidatePath('/manage/participants');
  revalidatePath('/manage/batches');
  revalidatePath('/manage/sessions');
  revalidatePath('/manage/payments');
  revalidatePath('/room');
  return {ok:true,data:{deleted:true}};
}

export async function inviteExistingParticipant(participantId: string): Promise<Result<{ email: string }>> {
  const team = await getTeam(['admin']);
  if (!team.ok) return team;
  if (!isUuid(participantId)) return { ok: false, message: 'That participant could not be found.' };
  const { data: participant, error } = await team.data.client.from('participants').select('participant_id,email,full_name,auth_user_id,registration_status').eq('participant_id', participantId).maybeSingle();
  if (error || !participant?.email) return { ok: false, message: 'A valid email address is required before inviting this participant.' };
  if (participant.auth_user_id) return { ok: false, message: 'This participant is already linked to an account.' };
  if (participant.registration_status !== 'onboarding') return { ok: false, message: 'Move the lead into onboarding and complete enrollment details before sending an account invitation.' };
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const base = process.env.APP_BASE_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!url || !key || !base) return { ok: false, message: 'Server-only invitation settings are incomplete.' };
  try {
    const admin = createAdminClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(participant.email, {
      data: { full_name: participant.full_name, participant_id: participant.participant_id },
      redirectTo: `${base.replace(/\/$/, '')}/auth/confirm?next=%2Flogin%2Fupdate-password`,
    });
    if (inviteError) return { ok: false, message: 'Invitation could not be sent. The participant record remains unchanged; verify the email and Supabase delivery settings.' };
    await team.data.client.from('participant_communications').insert({ participant_id: participant.participant_id, message_type: 'account_invitation', channel: 'email', subject: 'Account invitation', message_summary: 'Account invitation requested through Supabase Auth.', status: 'sent', sent_at: new Date().toISOString(), created_by: team.data.userId });
    revalidatePath('/manage/participants');
    return { ok: true, data: { email: participant.email } };
  } catch {
    return { ok: false, message: 'The invitation service could not be reached.' };
  }
}

function clean(value?: string | null): string | null { return value?.trim() || null; }
function isUuid(value: string): boolean { return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function isDate(value: string): boolean { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)); }
