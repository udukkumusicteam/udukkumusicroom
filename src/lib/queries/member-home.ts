'use client';

import { createClient, getBrowserUser } from '@/lib/supabase/browser';
import { umrDateKey } from '@/lib/format/dates';
import { getMemberSessions, type MemberSession } from '@/lib/queries/member-sessions';

export type MemberHomeData = {
  participant: { full_name: string; participant_code: string; email: string | null; phone: string | null; whatsapp_number: string | null; city: string | null; instrument_or_style: string | null; experience_level: string | null; musical_goals: string | null };
  membership: { package_name_snapshot: string; status: string; starts_on: string; ends_on: string | null; price_paise_snapshot: number | null } | null;
  batch: { name: string; recurring_days: number[]; starts_at_local: string | null; ends_at_local: string | null; timezone: string; facilitator_name: string | null } | null;
  sessions: MemberSession[];
  attendance: { present: number; absent: number; verified: number; monthPresent: number; monthVerified: number; monthly: Array<{ month: string; present: number; absent: number; verified: number }>; weekly: Array<{ start: string; present: number; absent: number; verified: number }> };
  outstanding_paise: number | null;
};
export type MemberHomeResult = { status: 'ready'; data: MemberHomeData | null } | { status: 'error'; message: string } | { status: 'not_configured' } | { status: 'signed_out' };

export async function getMemberHome(): Promise<MemberHomeResult> {
  const client = createClient();
  if (!client) return { status: 'not_configured' };
  const { data: { user }, error: authError } = await getBrowserUser(client);
  if (authError) return { status: 'error', message: 'We could not verify your sign-in. Please refresh and try again.' };
  if (!user) return { status: 'signed_out' };

  const { data: participant, error: participantError } = await client.from('participants')
    .select('participant_id,full_name,participant_code,email,phone,whatsapp_number,city,instrument_or_style,experience_level,musical_goals')
    .eq('auth_user_id', user.id).maybeSingle();
  if (participantError) return { status: 'error', message: 'Your member profile could not be loaded.' };
  if (!participant) return { status: 'ready', data: null };

  const today = umrDateKey();
  const monthStart = `${today.slice(0, 7)}-01`;
  const [memberships, assignments, sessionsResult, attendanceResult, balances] = await Promise.all([
    client.from('memberships').select('package_name_snapshot,status,starts_on,ends_on,price_paise_snapshot')
      .eq('participant_id', participant.participant_id).eq('status', 'active').lte('starts_on', today)
      .or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on', { ascending: false }).limit(1),
    client.from('participant_batch_assignments').select('batch_id,assigned_facilitator_id')
      .eq('participant_id', participant.participant_id).eq('assignment_status', 'active').lte('starts_on', today)
      .or(`ends_on.is.null,ends_on.gte.${today}`).order('starts_on', { ascending: false }).limit(1),
    getMemberSessions(),
    client.from('attendance').select('session_id,attendance_detail_status,verification_status')
      .eq('participant_id', participant.participant_id).eq('verification_status', 'verified').limit(500),
    client.from('invoice_balances').select('amount_due_paise').eq('participant_id', participant.participant_id).neq('status', 'draft'),
  ]);
  if (memberships.error || assignments.error || attendanceResult.error) return { status: 'error', message: 'Your membership or verified attendance summary could not be loaded.' };
  if (sessionsResult.status === 'error') return { status: 'error', message: sessionsResult.message };
  const sessions = sessionsResult.status === 'ready' ? sessionsResult.data : [];
  const assignment = assignments.data?.[0];
  let batch: MemberHomeData['batch'] = null;
  if (assignment?.batch_id) {
    const { data, error } = await client.from('batches')
      .select('name,recurring_days,starts_at_local,ends_at_local,timezone,facilitator_name')
      .eq('batch_id', assignment.batch_id).eq('visible_to_members', true).maybeSingle();
    if (error) return { status: 'error', message: 'Your current batch details could not be loaded.' };
    if (data) batch = { ...data, recurring_days: data.recurring_days ?? [] };
  }
  const verified = attendanceResult.data ?? [];
  const presentRows = verified.filter(row => ['present', 'late', 'left_early'].includes(row.attendance_detail_status));
  const absentRows = verified.filter(row => row.attendance_detail_status === 'absent');
  const sessionById = new Map(sessions.map(session => [session.session_id, session]));
  const inMonth = (row: typeof verified[number]) => {
    const session = sessionById.get(row.session_id);
    if (!session) return false;
    const sessionDate = umrDateKey(new Date(session.starts_at));
    return sessionDate >= monthStart && sessionDate <= today;
  };
  const monthKey = (value: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date(value));
  const monthly = new Map<string, { month: string; present: number; absent: number; verified: number }>();
  for (const row of verified) {
    const session = sessionById.get(row.session_id);
    if (!session || !['present', 'late', 'left_early', 'absent'].includes(row.attendance_detail_status)) continue;
    const key = monthKey(session.starts_at);
    const summary = monthly.get(key) ?? { month: key, present: 0, absent: 0, verified: 0 };
    summary.verified += 1;
    if (['present', 'late', 'left_early'].includes(row.attendance_detail_status)) summary.present += 1;
    else summary.absent += 1;
    monthly.set(key, summary);
  }
  const todayDate = new Date(`${today}T00:00:00Z`);
  const currentWeekStart = new Date(todayDate);
  currentWeekStart.setUTCDate(currentWeekStart.getUTCDate() - currentWeekStart.getUTCDay());
  const weekly = Array.from({ length: 4 }, (_, index) => {
    const startDate = new Date(currentWeekStart);
    startDate.setUTCDate(startDate.getUTCDate() - (3 - index) * 7);
    const start = startDate.toISOString().slice(0, 10);
    const endDate = new Date(startDate);
    endDate.setUTCDate(endDate.getUTCDate() + 6);
    const end = endDate.toISOString().slice(0, 10);
    const records = verified.filter(row => {
      const session = sessionById.get(row.session_id);
      if (!session || !['present','late','left_early','absent'].includes(row.attendance_detail_status)) return false;
      const sessionDate = umrDateKey(new Date(session.starts_at));
      return sessionDate >= start && sessionDate <= end;
    });
    const present = records.filter(row => ['present','late','left_early'].includes(row.attendance_detail_status)).length;
    const absent = records.filter(row => row.attendance_detail_status === 'absent').length;
    return { start, present, absent, verified: present + absent };
  });
  const member = memberships.data?.[0] ?? null;
  return { status: 'ready', data: {
    participant: participant as MemberHomeData['participant'],
    membership: member as MemberHomeData['membership'],
    batch,
    sessions,
    attendance: {
      present: presentRows.length,
      absent: absentRows.length,
      verified: presentRows.length + absentRows.length,
      monthPresent: presentRows.filter(inMonth).length,
      monthVerified: verified.filter(row => inMonth(row) && ['present', 'late', 'left_early', 'absent'].includes(row.attendance_detail_status)).length,
      monthly: [...monthly.values()].sort((a, b) => b.month.localeCompare(a.month)).slice(0, 12).reverse(),
      weekly,
    },
    outstanding_paise: balances.error ? null : (balances.data ?? []).reduce((sum, row) => sum + Math.max(0, Number(row.amount_due_paise)), 0),
  } };
}

export async function updateMyMemberProfile(input: { full_name: string; phone: string; whatsapp_number: string; city: string; instrument_or_style: string; experience_level: string; musical_goals: string }): Promise<{ ok: boolean; message: string }> {
  const client = createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is unavailable.' };
  const { data: { user }, error: authError } = await getBrowserUser(client);
  if (authError || !user) return { ok: false, message: 'Please sign in again.' };
  const clean = Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value.trim()]));
  if (!clean.full_name || clean.full_name.length > 120) return { ok: false, message: 'Enter a name of 1–120 characters.' };
  if (clean.phone.length > 40 || clean.whatsapp_number.length > 40 || clean.city.length > 120 || clean.instrument_or_style.length > 160 || clean.experience_level.length > 120 || clean.musical_goals.length > 1000) return { ok: false, message: 'One or more profile fields exceed the allowed length.' };
  const { data, error } = await client.from('participants').update({
    full_name: clean.full_name,
    phone: clean.phone || null,
    whatsapp_number: clean.whatsapp_number || null,
    city: clean.city || null,
    instrument_or_style: clean.instrument_or_style || null,
    experience_level: clean.experience_level || null,
    musical_goals: clean.musical_goals || null,
  }).eq('auth_user_id', user.id).select('participant_id').maybeSingle();
  if (error || !data) return { ok: false, message: 'Your profile could not be saved. Please retry or contact the team.' };
  return { ok: true, message: 'Your profile was saved.' };
}
