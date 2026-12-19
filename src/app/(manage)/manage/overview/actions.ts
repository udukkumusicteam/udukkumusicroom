'use server';

import { createClient } from '@/lib/supabase/server';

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

  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const [participants, activeMemberships, batches, sessions, attendance, announcements, events] = await Promise.all([
    client.from('user_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'member'),
    client.from('subscriptions').select('subscription_id', { count: 'exact', head: true }).eq('status', 'active').or(`ends_on.is.null,ends_on.gte.${today}`),
    client.from('batches').select('batch_id', { count: 'exact', head: true }).eq('active', true),
    client.from('sessions').select('session_id', { count: 'exact', head: true }).eq('status', 'upcoming').gte('starts_at', now),
    client.from('attendance').select('attendance_id', { count: 'exact', head: true }),
    client.from('announcements').select('announcement_id', { count: 'exact', head: true }),
    client.from('community_events').select('event_id', { count: 'exact', head: true }),
  ]);
  if ([participants, activeMemberships, batches, sessions, attendance, announcements, events].some(result => result.error)) {
    return { ok: false, message: 'Analytics could not be loaded. Check that the portal migrations and administrator RLS policies are applied.' };
  }
  return { ok: true, data: {
    participants: participants.count ?? 0,
    activeMemberships: activeMemberships.count ?? 0,
    batches: batches.count ?? 0,
    upcomingSessions: sessions.count ?? 0,
    attendanceRecords: attendance.count ?? 0,
    communityItems: (announcements.count ?? 0) + (events.count ?? 0),
  } };
}
