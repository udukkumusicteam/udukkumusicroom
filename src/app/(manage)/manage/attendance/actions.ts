'use server';

import 'server-only';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
type Team = { client: NonNullable<Awaited<ReturnType<typeof createClient>>>; userId: string; roles: Set<string> };

async function getTeam(allowed = ['admin','facilitator','community_growth']): Promise<Result<Team>> {
  const client = await createClient();
  if (!client) return { ok:false,message:'Secure sign-in is not configured.' };
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user)return {ok:false,message:'Sign in again to manage attendance.'};
  const {data:rows,error:roleError}=await client.from('user_roles').select('role').eq('user_id',user.id);
  if(roleError)return {ok:false,message:'Your team role could not be verified.'};
  const roles=new Set((rows??[]).map(row=>String(row.role)));
  if(!allowed.some(role=>roles.has(role)))return {ok:false,message:'You do not have permission to view attendance.'};
  return {ok:true,data:{client,userId:user.id,roles}};
}

function getLocalDayBounds(date = new Date()) {
  const local = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  return { day:local, start:new Date(`${local}T00:00:00+05:30`).toISOString(), end:new Date(`${local}T00:00:00+05:30`).getTime()+86_400_000 };
}

export type AttendanceDashboardSession = {
  session_id:string; title:string; batch_id:string; batch_name:string; facilitator_user_id:string|null;
  starts_at:string; ends_at:string; actual_started_at:string|null; actual_ended_at:string|null;
  status:string; attendance_review_status:string; expected_count:number; present_count:number;
  absent_count:number; pending_count:number; review_count:number;
};
export type AttendanceDashboardData = {
  canEdit:boolean;
  sessions:AttendanceDashboardSession[];
  metrics:{scheduled:number;completed:number;today:number;expected:number;present:number;absent:number;attendanceRate:number;pending:number;review:number;participantsWithIssues:number};
};

export async function getAttendanceDashboard():Promise<Result<AttendanceDashboardData>> {
  const team=await getTeam();if(!team.ok)return team;
  const now=new Date();
  const today=getLocalDayBounds(now);
  const month=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit'}).format(now);
  const [monthYear,monthNumber]=month.split('-').map(Number);
  const monthStart=new Date(`${month}-01T00:00:00+05:30`).toISOString();
  const nextMonthDate=new Date(Date.UTC(monthYear,monthNumber,1)).toISOString().slice(0,10);
  const monthEnd=new Date(`${nextMonthDate}T00:00:00+05:30`).toISOString();
  const sessionsResult=await team.data.client.from('sessions').select('session_id,batch_id,title,facilitator_user_id,starts_at,ends_at,actual_started_at,actual_ended_at,status,attendance_review_status,batches(name)').gte('starts_at',monthStart).lt('starts_at',monthEnd).order('starts_at');
  if(sessionsResult.error)return {ok:false,message:'Attendance dashboard could not be loaded. Check migration 0008 and attendance access policies.'};
  const sessions=sessionsResult.data??[];const sessionIds=sessions.map(row=>row.session_id);
  const rosterResult=sessionIds.length?await team.data.client.from('session_participants').select('session_id,participant_id,roster_status').in('session_id',sessionIds):{data:[],error:null};
  if(rosterResult.error)return {ok:false,message:'Attendance rosters could not be loaded.'};
  const attendanceResult=sessionIds.length?await team.data.client.from('attendance').select('attendance_id,session_id,participant_id,attendance_detail_status,verification_status').in('session_id',sessionIds):{data:[],error:null};
  if(attendanceResult.error)return {ok:false,message:'Attendance records could not be loaded.'};
  const rosterBySession=new Map<string,Set<string>>();
  for(const row of rosterResult.data??[]){if(row.roster_status!=='expected')continue;const set=rosterBySession.get(row.session_id)??new Set<string>();set.add(row.participant_id);rosterBySession.set(row.session_id,set);}
  const attendanceBySession=new Map<string,Array<{participant_id:string|null;attendance_detail_status:string;verification_status:string}>>();
  for(const row of attendanceResult.data??[]){const list=attendanceBySession.get(row.session_id)??[];list.push(row);attendanceBySession.set(row.session_id,list);}
  const data:AttendanceDashboardSession[]=sessions.map(row=>{
    const batch=Array.isArray(row.batches)?row.batches[0]:row.batches;
    const rows=attendanceBySession.get(row.session_id)??[];
    return {session_id:row.session_id,title:row.title,batch_id:row.batch_id,batch_name:batch?.name??'Batch',facilitator_user_id:row.facilitator_user_id,starts_at:row.starts_at,ends_at:row.ends_at,actual_started_at:row.actual_started_at,actual_ended_at:row.actual_ended_at,status:row.status,attendance_review_status:row.attendance_review_status,expected_count:rosterBySession.get(row.session_id)?.size??0,present_count:rows.filter(item=>item.verification_status==='verified'&&['present','late','left_early'].includes(item.attendance_detail_status)).length,absent_count:rows.filter(item=>item.verification_status==='verified'&&item.attendance_detail_status==='absent').length,pending_count:rows.filter(item=>['not_verified','pending_verification'].includes(item.verification_status)).length,review_count:rows.filter(item=>item.verification_status==='needs_review').length};
  });
  const todaySessions=data.filter(row=>row.starts_at>=today.start&&row.starts_at<new Date(today.end).toISOString());
  const eligibleSessions=data.filter(row=>row.status!=='cancelled'&&row.status!=='rescheduled');
  const attendanceSessions=eligibleSessions.filter(row=>row.starts_at<=now.toISOString()||row.status==='completed'||row.status==='live');
  const expected=attendanceSessions.reduce((sum,row)=>sum+row.expected_count,0);
  const present=attendanceSessions.reduce((sum,row)=>sum+row.present_count,0);
  const absent=attendanceSessions.reduce((sum,row)=>sum+row.absent_count,0);
  const pending=attendanceSessions.reduce((sum,row)=>sum+row.pending_count,0);
  const review=attendanceSessions.reduce((sum,row)=>sum+row.review_count+(row.attendance_review_status==='needs_review'?1:0),0);
  const participantsWithIssues=new Set(attendanceSessions.flatMap(session=>(attendanceBySession.get(session.session_id)??[]).filter(row=>['absent','late','left_early'].includes(row.attendance_detail_status)||row.verification_status==='needs_review').map(row=>row.participant_id).filter((id):id is string=>Boolean(id)))).size;
  return {ok:true,data:{canEdit:team.data.roles.has('admin')||team.data.roles.has('facilitator'),sessions:data,metrics:{scheduled:eligibleSessions.length,completed:eligibleSessions.filter(row=>row.status==='completed').length,today:todaySessions.length,expected,present,absent,attendanceRate:expected?Math.round(present/expected*100):0,pending,review,participantsWithIssues}}};
}

export type AttendanceSheetRow={attendance_id:string|null;participant_id:string;participant_code:string;participant_name:string;roster_status:string;membership_id:string|null;attendance_detail_status:string|null;verification_status:string|null;cashback_qualification_status:string|null;camera_verification_status:string|null;verified_video_seconds:number|null;total_meeting_seconds:number|null;unresolved_interval_count:number;first_join_at:string|null;last_leave_at:string|null;total_rejoins:number;checkpoints:Array<{checkpoint_id:string;checkpoint_type:string;checkpoint_status:string;marked_at:string;notes:string|null}>};
export type AttendanceSessionSheet={session:AttendanceDashboardSession;rows:AttendanceSheetRow[];canEdit:boolean};

export async function getAttendanceSessionSheet(sessionId:string):Promise<Result<AttendanceSessionSheet>> {
  const team=await getTeam();if(!team.ok)return team;
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId))return {ok:false,message:'Session not found.'};
  const {data:session,error:sessionError}=await team.data.client.from('sessions').select('session_id,title,batch_id,facilitator_user_id,starts_at,ends_at,actual_started_at,actual_ended_at,status,attendance_review_status,batches(name)').eq('session_id',sessionId).maybeSingle();
  if(sessionError||!session)return {ok:false,message:'Session could not be loaded or you are not assigned to it.'};
  const [rosterResult,attendanceResult]=await Promise.all([
    team.data.client.from('session_participants').select('participant_id,roster_status,participants(participant_id,participant_code,full_name)').eq('session_id',sessionId).order('created_at'),
    team.data.client.from('attendance').select('attendance_id,participant_id,membership_id,attendance_detail_status,verification_status,cashback_qualification_status,camera_verification_status,verified_video_seconds').eq('session_id',sessionId),
  ]);
  if(rosterResult.error||attendanceResult.error)return {ok:false,message:'Session roster or attendance records could not be loaded.'};
  const attendanceRows=attendanceResult.data??[];const ids=attendanceRows.map(row=>row.attendance_id);
  const [checkpointResult,durationResult]=ids.length?await Promise.all([
    team.data.client.from('attendance_checkpoints').select('checkpoint_id,attendance_id,checkpoint_type,checkpoint_status,marked_at,notes').in('attendance_id',ids).order('marked_at',{ascending:false}),
    team.data.client.from('attendance_interval_totals').select('attendance_id,total_meeting_seconds,unresolved_interval_count,first_join_at,last_leave_at,total_rejoins').in('attendance_id',ids),
  ]):[{data:[],error:null},{data:[],error:null}];
  if(checkpointResult.error||durationResult.error)return {ok:false,message:'Attendance evidence could not be loaded.'};
  const attendances=new Map(attendanceRows.map(row=>[row.participant_id,row]));
  const checkpoints=new Map<string,AttendanceSheetRow['checkpoints']>();for(const item of checkpointResult.data??[]){const list=checkpoints.get(item.attendance_id)??[];list.push(item);checkpoints.set(item.attendance_id,list);}
  const durations=new Map((durationResult.data??[]).map(row=>[row.attendance_id,{total_meeting_seconds:row.total_meeting_seconds,unresolved_interval_count:row.unresolved_interval_count,first_join_at:row.first_join_at,last_leave_at:row.last_leave_at,total_rejoins:row.total_rejoins}]));
  const rows:AttendanceSheetRow[]=(rosterResult.data??[]).map(item=>{
    const person=Array.isArray(item.participants)?item.participants[0]:item.participants;
    const record=attendances.get(item.participant_id);const duration=record?durations.get(record.attendance_id):undefined;
    return {attendance_id:record?.attendance_id??null,participant_id:item.participant_id,participant_code:person?.participant_code??'',participant_name:person?.full_name??'Participant',roster_status:item.roster_status,membership_id:record?.membership_id??null,attendance_detail_status:record?.attendance_detail_status??null,verification_status:record?.verification_status??null,cashback_qualification_status:record?.cashback_qualification_status??null,camera_verification_status:record?.camera_verification_status??null,verified_video_seconds:record?.verified_video_seconds??null,total_meeting_seconds:duration?.total_meeting_seconds??null,unresolved_interval_count:duration?.unresolved_interval_count??0,first_join_at:duration?.first_join_at??null,last_leave_at:duration?.last_leave_at??null,total_rejoins:duration?.total_rejoins??0,checkpoints:record?checkpoints.get(record.attendance_id)??[]:[]};
  });
  const batch=Array.isArray(session.batches)?session.batches[0]:session.batches;
  const base=rows.reduce((x,row)=>({expected_count:x.expected_count+1,present_count:x.present_count+(['present','late','left_early'].includes(row.attendance_detail_status??'')?1:0),absent_count:x.absent_count+(row.attendance_detail_status==='absent'?1:0),pending_count:x.pending_count+(['not_verified','pending_verification'].includes(row.verification_status??'')?1:0),review_count:x.review_count+(row.verification_status==='needs_review'?1:0)}),{expected_count:0,present_count:0,absent_count:0,pending_count:0,review_count:0});
  return {ok:true,data:{session:{session_id:session.session_id,title:session.title,batch_id:session.batch_id,batch_name:batch?.name??'Batch',facilitator_user_id:session.facilitator_user_id,starts_at:session.starts_at,ends_at:session.ends_at,actual_started_at:session.actual_started_at,actual_ended_at:session.actual_ended_at,status:session.status,attendance_review_status:session.attendance_review_status,...base},rows,canEdit:team.data.roles.has('admin')||team.data.roles.has('facilitator')}};
}

export async function setAttendanceDisposition(input:{session_id:string;participant_id:string;status:'present'|'absent'|'late'|'left_early'|'pending_verification';reason?:string}):Promise<Result<{attendance_id:string}>> {
  const team=await getTeam(['admin','facilitator']);if(!team.ok)return team;
  if(!/^[0-9a-f-]{36}$/i.test(input.session_id)||!/^[0-9a-f-]{36}$/i.test(input.participant_id)||!['present','absent','late','left_early','pending_verification'].includes(input.status))return {ok:false,message:'Choose a valid attendance status.'};
  const {data,error}=await team.data.client.rpc('set_attendance_disposition',{_session_id:input.session_id,_participant_id:input.participant_id,_detail_status:input.status,_reason:input.reason?.trim()||null});
  if(error||!data)return {ok:false,message:error?.message??'Attendance status could not be saved.'};
  revalidatePath('/manage/attendance');
  return {ok:true,data:{attendance_id:data}};
}

export async function verifyAttendanceRecord(attendanceId:string):Promise<Result<{verified:true}>> {
  const team=await getTeam(['admin','facilitator']);if(!team.ok)return team;
  if(!/^[0-9a-f-]{36}$/i.test(attendanceId))return {ok:false,message:'Attendance record not found.'};
  const {data,error}=await team.data.client.rpc('verify_attendance_record',{_attendance_id:attendanceId});
  if(error||data!==true)return {ok:false,message:error?.message??'Attendance could not be verified.'};
  revalidatePath('/manage/attendance');
  return {ok:true,data:{verified:true}};
}

export async function markAttendanceCheckpoint(input:{session_id:string;participant_id:string;checkpoint_type:'start'|'middle'|'end';checkpoint_status:'present'|'not_present'|'not_applicable';notes?:string}):Promise<Result<{attendance_id:string}>> {
  const team=await getTeam(['admin','facilitator']);if(!team.ok)return team;
  if(!/^[0-9a-f-]{36}$/i.test(input.session_id)||!/^[0-9a-f-]{36}$/i.test(input.participant_id)||!['start','middle','end'].includes(input.checkpoint_type)||!['present','not_present','not_applicable'].includes(input.checkpoint_status)||(input.checkpoint_status==='not_applicable'&&!input.notes?.trim()))return {ok:false,message:'Check the checkpoint status and provide a reason for Not Applicable.'};
  const {data,error}=await team.data.client.rpc('record_attendance_checkpoint',{_session_id:input.session_id,_participant_id:input.participant_id,_checkpoint_type:input.checkpoint_type,_checkpoint_status:input.checkpoint_status,_notes:input.notes?.trim()||null});
  if(error||!data)return {ok:false,message:error?.message??'Attendance checkpoint could not be saved.'};
  revalidatePath('/manage/attendance');
  return {ok:true,data:{attendance_id:data}};
}

export async function reviewAttendanceEvidence(input:{attendance_id:string;decision:'verified'|'pending_verification'|'does_not_qualify';camera_seconds:number|null;verify_intervals:boolean;reason:string}):Promise<Result<{reviewed:true}>>{
 const team=await getTeam(['admin','facilitator']);if(!team.ok)return team;
 if(!/^[0-9a-f-]{36}$/i.test(input.attendance_id)||!['verified','pending_verification','does_not_qualify'].includes(input.decision)||!input.reason.trim()||(input.camera_seconds!==null&&(!Number.isInteger(input.camera_seconds)||input.camera_seconds<0)))return{ok:false,message:'Enter a valid evidence review and a reason.'};
 const {data,error}=await team.data.client.rpc('review_attendance_evidence',{_attendance_id:input.attendance_id,_decision:input.decision,_camera_seconds:input.camera_seconds,_verify_intervals:input.verify_intervals,_reason:input.reason.trim()});
 if(error||data!==true)return{ok:false,message:error?.message??'Attendance evidence review was not saved.'};revalidatePath('/manage/attendance');revalidatePath('/manage/cashback');return{ok:true,data:{reviewed:true}};
}
