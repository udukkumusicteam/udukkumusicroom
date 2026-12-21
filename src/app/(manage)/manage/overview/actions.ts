'use server';

import { createClient } from '@/lib/supabase/server';
import {umrDateKey} from '@/lib/format/dates';

type Counts = {
  participants: number;
  activeMemberships: number;
  batches: number;
  upcomingSessions: number;
  attendanceRecords: number;
  communityItems: number;
};
type Result = { ok: true; data: Counts } | { ok: false; message: string };

export async function getOverviewCounts(): Promise<Result> {
  const client = await createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { ok: false, message: 'Sign in again to view team analytics.' };
  const { data: roles, error: roleError } = await client.from('user_roles').select('role').eq('user_id', user.id);
  if (roleError || !roles?.some(row => row.role === 'admin')) return { ok: false, message: 'Only an administrator can view team-wide analytics.' };

  const today = umrDateKey();
  const now = new Date().toISOString();
  const [participants, activeMemberships, batches, sessions, attendance, community] = await Promise.all([
    client.from('participants').select('participant_id', { count: 'exact', head: true }).eq('registration_status', 'active').eq('administrative_status', 'active'),
    client.from('memberships').select('membership_id', { count: 'exact', head: true }).eq('status', 'active').lte('starts_on', today).or(`ends_on.is.null,ends_on.gte.${today}`),
    client.from('batches').select('batch_id', { count: 'exact', head: true }).eq('lifecycle_status', 'active'),
    client.from('sessions').select('session_id', { count: 'exact', head: true }).eq('status', 'upcoming').gte('starts_at', now),
    client.from('attendance').select('attendance_id', { count: 'exact', head: true }),
    client.from('community_messages').select('message_id', { count: 'exact', head: true }).eq('publication_status', 'published').or(`expires_at.is.null,expires_at.gt.${now}`),
  ]);
  if ([participants, activeMemberships, batches, sessions, attendance, community].some(result => result.error)) {
    return { ok: false, message: 'Overview data could not be loaded. Check that required portal migrations and administrator RLS policies are applied.' };
  }
  return { ok: true, data: {
    participants: participants.count ?? 0,
    activeMemberships: activeMemberships.count ?? 0,
    batches: batches.count ?? 0,
    upcomingSessions: sessions.count ?? 0,
    attendanceRecords: attendance.count ?? 0,
    communityItems: community.count ?? 0,
  } };
}
