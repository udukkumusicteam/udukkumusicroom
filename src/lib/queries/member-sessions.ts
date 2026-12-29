'use client';

import { createClient, getBrowserUser } from '@/lib/supabase/browser';

export type MemberJoinAttempt = { attempt_id:string; session_id:string; clicked_at:string };
export type MemberSession = {
  session_id: string;
  batch_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled' | 'rescheduled';
  cancellation_or_change_reason: string | null;
  meeting_url?:string|null;
};
export type AttendanceInterval = {
  interval_id: string;
  joined_at: string;
  left_at: string | null;
  source: string;
  verified: boolean;
};
export type AttendanceSummary = {
  status: 'pending' | 'valid' | 'invalid' | 'absent' | 'disputed' | 'present' | 'late' | 'left_early' | 'pending_verification' | 'excused';
  verification_status: 'not_verified' | 'pending_verification' | 'verified' | 'needs_review' | 'rejected';
  presence_seconds: number | null;
  verified_video_seconds: number | null;
  facilitator_note: string | null;
  correction_reason: string | null;
} | null;
export type QueryResult<T> =
  | { status: 'ready'; data: T }
  | { status: 'not_configured' }
  | { status: 'signed_out' }
  | { status: 'error'; message: string };

async function getMemberParticipantId(client: NonNullable<ReturnType<typeof createClient>>, userId: string): Promise<{id:string|null;error:boolean}> {
  const {data,error}=await client.from('participants').select('participant_id').eq('auth_user_id',userId).maybeSingle();
  return {id:data?.participant_id??null,error:Boolean(error)};
}

async function getMemberSessionRows(client: NonNullable<ReturnType<typeof createClient>>, participantId:string, userId:string):Promise<{rows:MemberSession[];error:boolean}> {
  const {data:roster,error:rosterError}=await client.from('session_participants').select('session_id').eq('participant_id',participantId).in('roster_status',['expected','completed']);
  if(rosterError)return{rows:[],error:true};
  const ids=[...new Set((roster??[]).map(row=>row.session_id))];if(!ids.length)return{rows:[],error:false};
  const [{data,error},{data:meetings,error:meetingError},{data:personalMeetings,error:personalMeetingError},{data:memberLink,error:memberLinkError}]=await Promise.all([
    client.from('sessions').select('session_id,batch_id,title,starts_at,ends_at,status,cancellation_or_change_reason').in('session_id',ids).order('starts_at',{ascending:false}),
    client.from('session_meetings').select('session_id,join_url').in('session_id',ids),
    client.from('participant_session_meetings').select('session_id,join_url').eq('user_id',userId).in('session_id',ids),
    client.from('member_meeting_links').select('join_url').eq('user_id',userId).eq('provider','google_meet').maybeSingle(),
  ]);
  if(error||meetingError||personalMeetingError||memberLinkError)return{rows:[],error:true};
  const links=new Map((meetings??[]).map(row=>[row.session_id,row.join_url]));
  const personalLinks=new Map((personalMeetings??[]).map(row=>[row.session_id,row.join_url]));
  return{rows:(data??[]).map(row=>({...row,meeting_url:personalLinks.get(row.session_id)??memberLink?.join_url??links.get(row.session_id)??null})) as MemberSession[],error:false};
}

export async function getMemberSessions(): Promise<QueryResult<MemberSession[]>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await getBrowserUser(client);
  if (authError) return { status: 'error', message: 'We could not check your sign-in. Please try again.' };
  if (!auth.user) return { status: 'signed_out' };

  const participant=await getMemberParticipantId(client,auth.user.id);
  if(participant.error)return{status:'error',message:'Your session schedule could not be loaded.'};
  if(!participant.id)return{status:'ready',data:[]};
  const result=await getMemberSessionRows(client,participant.id,auth.user.id);
  if(result.error)return{status:'error',message:'Your session schedule could not be loaded.'};
  return{status:'ready',data:result.rows};
}

export async function recordMemberJoinAttempt(sessionId:string):Promise<{ok:boolean;message?:string}>{
  const client=createClient();
  if(!client)return{ok:false,message:'Sign-in is unavailable.'};
  const{error}=await client.rpc('record_member_meeting_join_attempt',{_session_id:sessionId});
  return error?{ok:false,message:error.message}:{ok:true};
}

export async function getMemberJoinAttempts():Promise<QueryResult<MemberJoinAttempt[]>>{
  const client=createClient();
  if(!client)return{status:'not_configured'};
  const{data:{user},error:authError}=await getBrowserUser(client);
  if(authError)return{status:'error',message:'Join activity could not be loaded.'};
  if(!user)return{status:'signed_out'};
  const{data:participant,error:participantError}=await client.from('participants').select('participant_id').eq('auth_user_id',user.id).maybeSingle();
  if(participantError)return{status:'error',message:'Join activity could not be loaded.'};
  if(!participant)return{status:'ready',data:[]};
  const{data,error}=await client.from('member_meeting_join_attempts').select('attempt_id,session_id,clicked_at').eq('participant_id',participant.participant_id).order('clicked_at',{ascending:false}).limit(500);
  if(error)return{status:'error',message:'Join activity could not be loaded.'};
  return{status:'ready',data:(data??[]) as MemberJoinAttempt[]};
}

export async function getMemberNextSession(): Promise<QueryResult<{ session: MemberSession; joinUrl: string | null } | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await getBrowserUser(client);
  if (authError) return { status: 'error', message: 'Your next session could not be loaded.' };
  if (!auth.user) return { status: 'signed_out' };
  const participant=await getMemberParticipantId(client,auth.user.id);
  if(participant.error)return{status:'error',message:'Your next session could not be loaded.'};
  if(!participant.id)return{status:'ready',data:null};
  const sessions=await getMemberSessionRows(client,participant.id,auth.user.id);
  if(sessions.error)return{status:'error',message:'Your next session could not be loaded.'};
  const session=sessions.rows.filter(row=>['upcoming','live'].includes(row.status)&&row.ends_at>=new Date().toISOString()).sort((a,b)=>a.starts_at.localeCompare(b.starts_at))[0]??null;
  if(!session)return{status:'ready',data:null};
  const meeting = await getMemberSessionJoinUrl(session.session_id);
  if (meeting.status !== 'ready') return meeting;
  return { status: 'ready', data: { session: session as MemberSession, joinUrl: meeting.data } };
}

export async function getMemberSessionJoinUrl(sessionId: string): Promise<QueryResult<string | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await getBrowserUser(client);
  if (authError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (!auth.user) return { status: 'signed_out' };
  const { data: sessionLink, error: sessionLinkError } = await client.from('participant_session_meetings')
    .select('join_url').eq('session_id', sessionId).eq('user_id', auth.user.id).maybeSingle();
  if (sessionLinkError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (typeof sessionLink?.join_url === 'string') return { status: 'ready', data: sessionLink.join_url };

  const { data: memberLink, error: memberLinkError } = await client.from('member_meeting_links')
    .select('join_url').eq('user_id', auth.user.id).eq('provider','google_meet').maybeSingle();
  if (memberLinkError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (typeof memberLink?.join_url === 'string') return { status: 'ready', data: memberLink.join_url };

  const { data, error } = await client.from('session_meetings').select('join_url').eq('session_id', sessionId).maybeSingle();
  if (error) return { status: 'error', message: 'Meeting details could not be loaded.' };
  return { status: 'ready', data: typeof data?.join_url === 'string' ? data.join_url : null };
}

export async function getMemberSessionDetail(sessionId: string): Promise<QueryResult<{ session: MemberSession; attendance: AttendanceSummary; intervals: AttendanceInterval[]; meetingUrl:string|null } | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await getBrowserUser(client);
  if (authError) return { status: 'error', message: 'We could not check your sign-in. Please try again.' };
  if (!auth.user) return { status: 'signed_out' };

  const participant=await getMemberParticipantId(client,auth.user.id);
  if(participant.error)return{status:'error',message:'Session details could not be loaded.'};
  if(!participant.id)return{status:'ready',data:null};
  const {data:roster,error:rosterError}=await client.from('session_participants').select('session_id').eq('session_id',sessionId).eq('participant_id',participant.id).in('roster_status',['expected','completed']).maybeSingle();
  if(rosterError)return{status:'error',message:'Session details could not be loaded.'};
  if(!roster)return{status:'ready',data:null};
  const {data:sessionData,error:sessionError}=await client.from('sessions').select('session_id,batch_id,title,starts_at,ends_at,status,cancellation_or_change_reason').eq('session_id',sessionId).maybeSingle();
  if(sessionError)return{status:'error',message:'Session details could not be loaded.'};if(!sessionData)return{status:'ready',data:null};
  const meetingResult=await getMemberSessionJoinUrl(sessionId);
  if(meetingResult.status==='error')return{status:'error',message:'Meeting link could not be loaded.'};
  const attendanceResult=await client.from('attendance').select('attendance_id,attendance_detail_status,verification_status,presence_seconds,verified_video_seconds').eq('session_id',sessionId).eq('participant_id',participant.id).maybeSingle();
  if(attendanceResult.error)return{status:'error',message:'Attendance evidence could not be loaded.'};
  const intervalResult=attendanceResult.data?await client.from('attendance_intervals').select('interval_id,joined_at,left_at,source,verified').eq('attendance_id',attendanceResult.data.attendance_id).order('joined_at'):{data:[],error:null};
  if(intervalResult.error)return{status:'error',message:'Attendance evidence could not be loaded.'};
  const attendance=attendanceResult.data?{status:attendanceResult.data.attendance_detail_status,verification_status:attendanceResult.data.verification_status,presence_seconds:attendanceResult.data.presence_seconds,verified_video_seconds:attendanceResult.data.verified_video_seconds,facilitator_note:null,correction_reason:null}:null;
  return{status:'ready',data:{session:sessionData as MemberSession,attendance:attendance as AttendanceSummary,intervals:(intervalResult.data??[]) as AttendanceInterval[],meetingUrl:meetingResult.status==='ready'?meetingResult.data:null}};
}
