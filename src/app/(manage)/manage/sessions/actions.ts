'use server';
/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase relation selections have generated-untyped relation payloads. */

import 'server-only';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
async function team(adminOnly = false) {
  const client = await createClient();
  if (!client) return { error: 'Secure sign-in is not configured.' } as const;
  const { data: { user } } = await client.auth.getUser();
  if (!user) return { error: 'Sign in again to manage sessions.' } as const;
  const { data: roles, error } = await client.from('user_roles').select('role').eq('user_id', user.id);
  const roleSet = new Set((roles ?? []).map(row => String(row.role)));
  if (error || !(adminOnly ? roleSet.has('admin') : ['admin', 'facilitator', 'community_growth'].some(role => roleSet.has(role)))) return { error: 'You do not have permission to manage sessions.' } as const;
  return { client, userId: user.id, roleSet } as const;
}
async function writeSessionMeetingLink(client:NonNullable<Awaited<ReturnType<typeof createClient>>>,sessionId:string,joinUrl:string,providerMeetingId:string|null):Promise<string|null>{
  if(!joinUrl){const{error}=await client.from('session_meetings').delete().eq('session_id',sessionId);return error?`Meeting link could not be removed: ${error.message}${error.code?` (${error.code})`:''}`:null;}
  const{data:current,error:readError}=await client.from('session_meetings').select('provider,provider_meeting_id').eq('session_id',sessionId).maybeSingle();
  if(readError)return `Existing meeting link could not be read: ${readError.message}${readError.code?` (${readError.code})`:''}`;
  const{error}=await client.from('session_meetings').upsert({session_id:sessionId,provider:current?.provider??'manual',provider_meeting_id:providerMeetingId??current?.provider_meeting_id??null,join_url:joinUrl},{onConflict:'session_id'});
  return error?`Meeting link could not be saved: ${error.message}${error.code?` (${error.code})`:''}`:null;
}

export type SessionRow = { session_id: string; batch_id: string; title: string; starts_at: string; ends_at: string; status: string; facilitator_user_id: string | null; facilitator_name?:string|null; cancellation_or_change_reason: string | null; batch: string; facilitator: string; expected: number; pending: number; meeting_url: string | null; canEditMeetingLink: boolean; join_attempts:Array<{participant_id:string;participant_name:string;clicked_at:string}> };
export type SessionsData = {sessions: SessionRow[]; batches: Array<{batch_id:string;name:string;recurring_days:number[];starts_at_local:string|null;ends_at_local:string|null;timezone:string;facilitator_user_id:string|null;facilitator_name?:string|null}>; facilitators:Array<{user_id:string;name:string}>; canEdit:boolean};
export type SessionNote = {note_id:string;note:string;note_type:string;created_at:string;author_id:string|null};
export async function getSessionNotes(sessionId:string):Promise<Result<SessionNote[]>>{
 const t=await team();if('error'in t)return{ok:false,message:t.error??'Access denied.'};
 const {data,error}=await t.client.from('session_notes').select('note_id,note,note_type,created_at,author_id').eq('session_id',sessionId).order('created_at',{ascending:false});
 if(error)return{ok:false,message:'Session notes are unavailable. Apply migration 0009 first.'};return{ok:true,data:data??[]};
}
export async function addSessionNote(input:{session_id:string;note:string;note_type:'internal'|'follow_up'|'technical'}):Promise<Result<{saved:true}>>{
 const t=await team();if('error'in t)return{ok:false,message:t.error??'Access denied.'};if(!input.note.trim())return{ok:false,message:'Enter a note.'};
 const {error}=await t.client.from('session_notes').insert({session_id:input.session_id,note:input.note.trim(),note_type:input.note_type,author_id:t.userId});if(error)return{ok:false,message:'Note could not be saved.'};revalidatePath('/manage/sessions');return{ok:true,data:{saved:true}};
}

export async function getSessions(): Promise<Result<SessionsData>> {
  const t=await team(); if ('error' in t) return {ok:false,message:t.error??'You do not have permission to manage sessions.'};
  const [sessionsWithNames, batchesWithNames, fs] = await Promise.all([
    t.client.from('sessions').select('session_id,batch_id,title,starts_at,ends_at,status,facilitator_user_id,facilitator_name,cancellation_or_change_reason,batches(name)').order('starts_at',{ascending:true}).limit(500),
    t.client.from('batches').select('batch_id,name,recurring_days,starts_at_local,ends_at_local,timezone,facilitator_user_id,facilitator_name').eq('active',true).order('name'),
    t.client.from('profiles').select('user_id,full_name').order('full_name'),
  ]);
  const missingFacilitatorNameColumn=(error:any)=>Boolean(error&&(error.code==='42703'||error.code==='PGRST204'||/facilitator_name.*(column|schema cache)|column .*facilitator_name/i.test(error.message??'')));
  const ss=missingFacilitatorNameColumn(sessionsWithNames.error)
    ?await t.client.from('sessions').select('session_id,batch_id,title,starts_at,ends_at,status,facilitator_user_id,cancellation_or_change_reason,batches(name)').order('starts_at',{ascending:true}).limit(500)
    :sessionsWithNames;
  const bs=missingFacilitatorNameColumn(batchesWithNames.error)
    ?await t.client.from('batches').select('batch_id,name,recurring_days,starts_at_local,ends_at_local,timezone,facilitator_user_id').eq('active',true).order('name')
    :batchesWithNames;
  if(ss.error) return {ok:false,message:`Sessions could not be loaded: ${ss.error.message}${ss.error.code?` (code ${ss.error.code})`:''}. Check access policies and migrations.`};
  if(bs.error) return {ok:false,message:`Batches could not be loaded: ${bs.error.message}${bs.error.code?` (code ${bs.error.code})`:''}. Apply the required scheduling migrations.`};
  const ids=(ss.data??[]).map(r=>r.session_id);
  const [roster, attendance, meetings, joinAttempts] = await Promise.all(ids.length?[
    t.client.from('session_participants').select('session_id,roster_status').in('session_id',ids),
    t.client.from('attendance').select('session_id,verification_status').in('session_id',ids),
    t.client.from('session_meetings').select('session_id,join_url').in('session_id',ids),
    t.client.from('member_meeting_join_attempts').select('attempt_id,session_id,participant_id,clicked_at').in('session_id',ids).order('clicked_at',{ascending:false}),
  ]:[Promise.resolve({data:[],error:null}),Promise.resolve({data:[],error:null}),Promise.resolve({data:[],error:null}),Promise.resolve({data:[],error:null})]);
  if(joinAttempts.error)return{ok:false,message:`Join-attempt activity could not be loaded: ${joinAttempts.error.message}${joinAttempts.error.code?` (${joinAttempts.error.code})`:''}`};
  const joinParticipantIds=[...new Set((joinAttempts.data??[]).map((x:any)=>x.participant_id))];
  const joinParticipants=joinParticipantIds.length?await t.client.from('participants').select('participant_id,full_name').in('participant_id',joinParticipantIds):{data:[],error:null};
  if(joinParticipants.error)return{ok:false,message:'Member join-attempt names could not be loaded.'};
  const joinParticipantMap=new Map((joinParticipants.data??[]).map((x:any)=>[x.participant_id,x.full_name]));
  const result=(ss.data??[]).map((r:any)=>{const b=Array.isArray(r.batches)?r.batches[0]:r.batches;const f=(fs.data??[]).find((person:any)=>person.user_id===r.facilitator_user_id);return {session_id:r.session_id,batch_id:r.batch_id,title:r.title,starts_at:r.starts_at,ends_at:r.ends_at,status:r.status,facilitator_user_id:r.facilitator_user_id,cancellation_or_change_reason:r.cancellation_or_change_reason,batch:b?.name??'Batch',facilitator:r.facilitator_name??f?.full_name??'Unassigned',expected:(roster.data??[]).filter((x:any)=>x.session_id===r.session_id&&x.roster_status==='expected').length,pending:(attendance.data??[]).filter((x:any)=>x.session_id===r.session_id&&x.verification_status!=='verified').length,meeting_url:(meetings.data??[]).find((x:any)=>x.session_id===r.session_id)?.join_url??null,canEditMeetingLink:t.roleSet.has('admin')||(t.roleSet.has('facilitator')&&r.facilitator_user_id===t.userId),join_attempts:(joinAttempts.data??[]).filter((x:any)=>x.session_id===r.session_id).map((x:any)=>({participant_id:x.participant_id,participant_name:joinParticipantMap.get(x.participant_id)??'Member',clicked_at:x.clicked_at}))};});
  return {ok:true,data:{sessions:result,batches:(bs.data??[]).map((x:any)=>({...x,recurring_days:x.recurring_days??[]})),facilitators:(fs.data??[]).map((x:any)=>({user_id:x.user_id,name:x.full_name??'Team member'})),canEdit:t.roleSet.has('admin')}};
}
export async function createSession(input:{title:string;batch_id:string;starts_at:string;ends_at:string;facilitator_user_id:string;facilitator_name?:string;meeting_url?:string;provider_meeting_id?:string;session_type?:string}):Promise<Result<{id:string}>> {
  const t=await team(true);if('error'in t)return{ok:false,message:t.error??'You do not have permission to manage sessions.'};
  if(!input.title.trim()||!input.batch_id||!Number.isFinite(Date.parse(input.starts_at))||!Number.isFinite(Date.parse(input.ends_at))||Date.parse(input.ends_at)<=Date.parse(input.starts_at))return{ok:false,message:'Enter a title, batch, and valid start/end times.'};if(input.meeting_url?.trim()){try{if(new URL(input.meeting_url).protocol!=='https:')return{ok:false,message:'Meeting links must use HTTPS.'};}catch{return{ok:false,message:'Enter a valid HTTPS meeting link.'}}}
  const profileResult=input.facilitator_user_id?'':await t.client.from('profiles').select('user_id,full_name');const facilitatorUserId=input.facilitator_user_id||((profileResult as any).data?.find((p:any)=>(p.full_name??'').trim().toLowerCase()===(input.facilitator_name??'').trim().toLowerCase())?.user_id??'');const facilitatorName=input.facilitator_name?.trim()||((profileResult as any).data?.find((p:any)=>p.user_id===facilitatorUserId)?.full_name??null);const overlap=facilitatorUserId?await t.client.from('sessions').select('session_id,title,starts_at,ends_at').eq('facilitator_user_id',facilitatorUserId).not('status','in','(cancelled,rescheduled)').lt('starts_at',input.ends_at).gt('ends_at',input.starts_at):{data:[]};
  if(overlap.data?.length)return{ok:false,message:`Facilitator conflict: ${overlap.data[0].title} overlaps this time.`};
  const sessionValues={title:input.title.trim(),batch_id:input.batch_id,starts_at:input.starts_at,ends_at:input.ends_at,facilitator_user_id:facilitatorUserId||null,facilitator_name:facilitatorName,status:'upcoming',session_type:input.session_type??'regular_practice'};let {data,error}=await t.client.from('sessions').insert(sessionValues).select('session_id').single();
  if(error&&(error.code==='42703'||error.code==='PGRST204'||/facilitator_name.*(column|schema cache)|column .*facilitator_name/i.test(error.message??''))){if(facilitatorName&&!facilitatorUserId)return{ok:false,message:'Apply migration 0022 to save a free-text facilitator name.'};const legacyValues={...sessionValues};delete (legacyValues as any).facilitator_name;({data,error}=await t.client.from('sessions').insert(legacyValues).select('session_id').single());}
  if(error||!data)return{ok:false,message:`Session could not be created: ${error?.message??'database returned no session'}${error?.code?` (code ${error.code})`:''}`};
  if(input.meeting_url?.trim()){const linkError=await writeSessionMeetingLink(t.client,data.session_id,input.meeting_url.trim(),input.provider_meeting_id?.trim()||null);if(linkError)return{ok:false,message:`Session was created, but ${linkError.toLowerCase()}`};}
  await t.client.rpc('sync_session_participant_roster',{_session_id:data.session_id});
  await t.client.rpc('notify_session_participants',{_session_id:data.session_id,_event_type:'scheduled',_title:'New practice session scheduled',_body:`${input.title.trim()} is scheduled for ${new Date(input.starts_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}.`});
  revalidatePath('/manage/sessions');revalidatePath('/manage/attendance');return{ok:true,data:{id:data.session_id}};
}
export async function saveSessionMeetingLink(sessionId:string,joinUrl:string):Promise<Result<{saved:true}>>{
 const t=await team();if('error'in t)return{ok:false,message:t.error??'Sign in to update a session link.'};
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId))return{ok:false,message:'Session not found.'};
 const admin=t.roleSet.has('admin'),facilitator=t.roleSet.has('facilitator');
 const{data:session,error:sessionError}=await t.client.from('sessions').select('session_id,facilitator_user_id').eq('session_id',sessionId).maybeSingle();
 if(sessionError||!session)return{ok:false,message:'Session not found or not available to your team account.'};
 if(!admin&&!(facilitator&&session.facilitator_user_id===t.userId))return{ok:false,message:'Only an administrator or the assigned facilitator can update this meeting link.'};
 const cleanUrl=joinUrl.trim();
 if(cleanUrl){try{const parsed=new URL(cleanUrl);if(parsed.protocol!=='https:'||cleanUrl.length>2048)return{ok:false,message:'Enter a valid HTTPS meeting URL up to 2,048 characters.'};}catch{return{ok:false,message:'Enter a valid HTTPS meeting URL.'};}}
 const linkError=await writeSessionMeetingLink(t.client,sessionId,cleanUrl,null);
 if(linkError)return{ok:false,message:linkError};
 revalidatePath('/manage/sessions');revalidatePath('/room/sessions');revalidatePath('/room/batch');
 return{ok:true,data:{saved:true}};
}
export async function generateSessions(input:{batch_id:string;start_date:string;end_date:string;days:number[];start_time:string;end_time:string;facilitator_user_id:string;facilitator_name?:string}):Promise<Result<{created:number;skipped:number}>>{
 const t=await team(true);if('error'in t)return{ok:false,message:t.error??'You do not have permission to manage sessions.'};
 const start=new Date(`${input.start_date}T00:00:00Z`),end=new Date(`${input.end_date}T00:00:00Z`);if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<start||!input.days.length)return{ok:false,message:'Choose a valid date range and at least one recurrence day.'};
 const {data:b,error:batchError}=await t.client.from('batches').select('name,timezone').eq('batch_id',input.batch_id).single();if(batchError||!b)return{ok:false,message:batchError?`Batch lookup failed: ${batchError.message}${batchError.code?` (code ${batchError.code})`:''}`:'Batch not found.'};
 const {data:existing,error:existingError}=await t.client.from('sessions').select('starts_at').eq('batch_id',input.batch_id).gte('starts_at',`${input.start_date}T00:00:00Z`).lte('starts_at',`${input.end_date}T23:59:59Z`);if(existingError)return{ok:false,message:`Existing sessions could not be checked: ${existingError.message}${existingError.code?` (code ${existingError.code})`:''}`};
 const profileQuery=input.facilitator_user_id?null:await t.client.from('profiles').select('user_id,full_name');if(profileQuery?.error)return{ok:false,message:`Facilitator names could not be checked: ${profileQuery.error.message}${profileQuery.error.code?` (code ${profileQuery.error.code})`:''}`};const profiles=profileQuery?.data??[];const facilitatorUserId=input.facilitator_user_id||profiles.find((p:any)=>(p.full_name??'').trim().toLowerCase()===(input.facilitator_name??'').trim().toLowerCase())?.user_id||null;const facilitatorName=input.facilitator_name?.trim()||profiles.find((p:any)=>p.user_id===facilitatorUserId)?.full_name||null;const seen=new Set((existing??[]).map(x=>new Date(x.starts_at).toISOString()));const rows:any[]=[];let skipped=0;
 for(let d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1)){if(!input.days.includes(d.getUTCDay()))continue;const date=d.toISOString().slice(0,10);const begins=new Date(`${date}T${input.start_time}:00${b.timezone==='Asia/Kolkata'?'+05:30':'Z'}`);const finishes=new Date(`${date}T${input.end_time}:00${b.timezone==='Asia/Kolkata'?'+05:30':'Z'}`);if(finishes<=begins)return{ok:false,message:'End time must be after start time.'};if(seen.has(begins.toISOString())){skipped++;continue;}rows.push({title:`${b.name} practice`,batch_id:input.batch_id,starts_at:begins.toISOString(),ends_at:finishes.toISOString(),facilitator_user_id:facilitatorUserId,facilitator_name:facilitatorName,status:'upcoming'});seen.add(begins.toISOString());}
 if(rows.length&&facilitatorUserId){
  const minStart=rows.reduce((m,r)=>r.starts_at<m?r.starts_at:m,rows[0].starts_at);
  const maxEnd=rows.reduce((m,r)=>r.ends_at>m?r.ends_at:m,rows[0].ends_at);
  const {data:overlaps,error:overlapError}=await t.client.from('sessions').select('title,starts_at,ends_at').eq('facilitator_user_id',facilitatorUserId).not('status','in','(cancelled,rescheduled)').lt('starts_at',maxEnd).gt('ends_at',minStart);if(overlapError)return{ok:false,message:`Facilitator availability could not be checked: ${overlapError.message}${overlapError.code?` (code ${overlapError.code})`:''}`};
  const collision=(overlaps??[]).find(existing=>rows.some(r=>new Date(existing.starts_at)<new Date(r.ends_at)&&new Date(existing.ends_at)>new Date(r.starts_at)));
  if(collision){const time=new Date(collision.starts_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});return{ok:false,message:`Facilitator conflict with ${collision.title} at ${time}. Resolve the conflict before generation.`};}
 }
 if(rows.length){const {data:created,error}=await t.client.from('sessions').insert(rows).select('session_id,title,starts_at');if(error)return{ok:false,message:`Could not generate sessions: ${error.message}${error.code?` (code ${error.code})`:''}`};for(const row of created??[]){await t.client.rpc('sync_session_participant_roster',{_session_id:row.session_id});await t.client.rpc('notify_session_participants',{_session_id:row.session_id,_event_type:'scheduled',_title:'New practice session scheduled',_body:`${row.title} is scheduled for ${new Date(row.starts_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}.`});}}
 revalidatePath('/manage/sessions');revalidatePath('/manage/attendance');return{ok:true,data:{created:rows.length,skipped}};
}
export async function deleteSession(sessionId:string):Promise<Result<{deleted:true}>>{
 const t=await team(true);if('error'in t)return{ok:false,message:t.error??'You do not have permission to delete sessions.'};
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId))return{ok:false,message:'Session not found.'};
 const {data,error}=await t.client.rpc('delete_session_and_related_records',{_session_id:sessionId});
 if(error)return{ok:false,message:`Session could not be deleted: ${error.message}${error.code?` (code ${error.code})`:''}`};
 if(!data)return{ok:false,message:'Session was already deleted or could not be found.'};
 revalidatePath('/manage/sessions');revalidatePath('/manage/attendance');revalidatePath('/room/sessions');revalidatePath('/room/batch');
 return{ok:true,data:{deleted:true}};
}

export async function changeSession(input:{session_id:string;action:'cancel'|'reschedule';reason:string;starts_at?:string;ends_at?:string}):Promise<Result<{id?:string}>>{
 const t=await team(true);if('error'in t)return{ok:false,message:t.error??'You do not have permission to manage sessions.'};if(!input.reason.trim())return{ok:false,message:'A reason is required.'};
 const {data:s}=await t.client.from('sessions').select('session_id,batch_id,title,starts_at,ends_at,facilitator_user_id,status').eq('session_id',input.session_id).single();if(!s)return{ok:false,message:'Session not found.'};
 if(input.action==='cancel'){const {error}=await t.client.from('sessions').update({status:'cancelled',cancellation_or_change_reason:input.reason.trim()}).eq('session_id',s.session_id);if(error)return{ok:false,message:'Session could not be cancelled.'};await t.client.rpc('notify_session_participants',{_session_id:s.session_id,_event_type:'cancelled',_title:'Practice session cancelled',_body:`${s.title} has been cancelled. Reason: ${input.reason.trim()}`});revalidatePath('/manage/sessions');return{ok:true,data:{}};}
 if(!input.starts_at||!input.ends_at||Date.parse(input.ends_at)<=Date.parse(input.starts_at))return{ok:false,message:'Choose a valid replacement schedule.'};
 const {error:oldError}=await t.client.from('sessions').update({status:'rescheduled',cancellation_or_change_reason:input.reason.trim()}).eq('session_id',s.session_id);if(oldError)return{ok:false,message:'Original session was not changed.'};
 const {data:newSession,error}=await t.client.from('sessions').insert({batch_id:s.batch_id,title:s.title,starts_at:input.starts_at,ends_at:input.ends_at,facilitator_user_id:s.facilitator_user_id,status:'upcoming',cancellation_or_change_reason:`Replacement for ${s.session_id}: ${input.reason.trim()}`}).select('session_id').single();if(error||!newSession)return{ok:false,message:'Original marked rescheduled; replacement session creation failed. Please contact an administrator.'};
 await t.client.rpc('sync_session_participant_roster',{_session_id:newSession.session_id});await t.client.rpc('notify_session_participants',{_session_id:newSession.session_id,_event_type:'rescheduled',_title:'Practice session rescheduled',_body:`${s.title} has moved to ${new Date(input.starts_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})}. Reason: ${input.reason.trim()}`});revalidatePath('/manage/sessions');return{ok:true,data:{id:newSession.session_id}};
}
