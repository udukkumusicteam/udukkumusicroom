'use client';

import { createClient } from '@/lib/supabase/browser';

export type MemberSession = {
  session_id: string;
  batch_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  status: 'upcoming' | 'live' | 'completed' | 'cancelled' | 'rescheduled';
  cancellation_or_change_reason: string | null;
};
export type AttendanceInterval = {
  interval_id: string;
  joined_at: string;
  left_at: string | null;
  source: string;
  verified: boolean;
};
export type AttendanceSummary = {
  status: 'pending' | 'valid' | 'invalid' | 'absent' | 'disputed';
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

export async function getMemberSessions(): Promise<QueryResult<MemberSession[]>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) return { status: 'error', message: 'We could not check your sign-in. Please try again.' };
  if (!auth.user) return { status: 'signed_out' };

  const { data: memberships, error: membershipError } = await client.from('batch_members').select('batch_id').eq('user_id', auth.user.id);
  if (membershipError) return { status: 'error', message: 'Your session schedule could not be loaded.' };
  const batchIds = [...new Set((memberships ?? []).map(row => String(row.batch_id)))];
  if (!batchIds.length) return { status: 'ready', data: [] };

  const { data, error } = await client.from('sessions')
    .select('session_id,batch_id,title,starts_at,ends_at,status,cancellation_or_change_reason')
    .in('batch_id', batchIds).order('starts_at', { ascending: false });
  if (error) return { status: 'error', message: 'Your session schedule could not be loaded.' };
  return { status: 'ready', data: (data ?? []) as MemberSession[] };
}

export async function getMemberNextSession(): Promise<QueryResult<{ session: MemberSession; joinUrl: string | null } | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) return { status: 'error', message: 'Your next session could not be loaded.' };
  if (!auth.user) return { status: 'signed_out' };
  const { data: memberships, error: membershipError } = await client.from('batch_members').select('batch_id').eq('user_id', auth.user.id);
  if (membershipError) return { status: 'error', message: 'Your next session could not be loaded.' };
  const batchIds = [...new Set((memberships ?? []).map(row => String(row.batch_id)))];
  if (!batchIds.length) return { status: 'ready', data: null };
  const { data: session, error } = await client.from('sessions')
    .select('session_id,batch_id,title,starts_at,ends_at,status,cancellation_or_change_reason')
    .in('batch_id', batchIds).in('status', ['upcoming', 'live']).gte('ends_at', new Date().toISOString())
    .order('starts_at', { ascending: true }).limit(1).maybeSingle();
  if (error) return { status: 'error', message: 'Your next session could not be loaded.' };
  if (!session) return { status: 'ready', data: null };
  const meeting = await getMemberSessionJoinUrl(session.session_id);
  if (meeting.status !== 'ready') return meeting;
  return { status: 'ready', data: { session: session as MemberSession, joinUrl: meeting.data } };
}

export async function getMemberSessionJoinUrl(sessionId: string): Promise<QueryResult<string | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (!auth.user) return { status: 'signed_out' };
  const { data: sessionLink, error: sessionLinkError } = await client.from('participant_session_meetings')
    .select('join_url').eq('session_id', sessionId).eq('user_id', auth.user.id).maybeSingle();
  if (sessionLinkError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (typeof sessionLink?.join_url === 'string') return { status: 'ready', data: sessionLink.join_url };

  const { data: memberLink, error: memberLinkError } = await client.from('member_meeting_links')
    .select('join_url').eq('user_id', auth.user.id).eq('provider', 'google_meet').maybeSingle();
  if (memberLinkError) return { status: 'error', message: 'Meeting details could not be loaded.' };
  if (typeof memberLink?.join_url === 'string') return { status: 'ready', data: memberLink.join_url };

  const { data, error } = await client.from('session_meetings').select('join_url').eq('session_id', sessionId).maybeSingle();
  if (error) return { status: 'error', message: 'Meeting details could not be loaded.' };
  return { status: 'ready', data: typeof data?.join_url === 'string' ? data.join_url : null };
}

export async function getMemberSessionDetail(sessionId: string): Promise<QueryResult<{ session: MemberSession; attendance: AttendanceSummary; intervals: AttendanceInterval[] } | null>> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) return { status: 'error', message: 'We could not check your sign-in. Please try again.' };
  if (!auth.user) return { status: 'signed_out' };

  const { data: memberships, error: membershipError } = await client.from('batch_members').select('batch_id').eq('user_id', auth.user.id);
  if (membershipError) return { status: 'error', message: 'Session details could not be loaded.' };
  const batchIds = [...new Set((memberships ?? []).map(row => String(row.batch_id)))];
  if (!batchIds.length) return { status: 'ready', data: null };

  const { data: sessionData, error: sessionError } = await client.from('sessions')
    .select('session_id,batch_id,title,starts_at,ends_at,status,cancellation_or_change_reason')
    .eq('session_id', sessionId).in('batch_id', batchIds).maybeSingle();
  if (sessionError) return { status: 'error', message: 'Session details could not be loaded.' };
  if (!sessionData) return { status: 'ready', data: null };

  const [attendanceResult, intervalResult] = await Promise.all([
    client.from('attendance').select('status,presence_seconds,verified_video_seconds,facilitator_note,correction_reason').eq('session_id', sessionId).eq('user_id', auth.user.id).maybeSingle(),
    client.from('attendance_intervals').select('interval_id,joined_at,left_at,source,verified').eq('session_id', sessionId).eq('user_id', auth.user.id).order('joined_at'),
  ]);
  if (attendanceResult.error || intervalResult.error) return { status: 'error', message: 'Attendance evidence could not be loaded.' };
  return {
    status: 'ready',
    data: {
      session: sessionData as MemberSession,
      attendance: attendanceResult.data as AttendanceSummary,
      intervals: (intervalResult.data ?? []) as AttendanceInterval[],
    },
  };
}
