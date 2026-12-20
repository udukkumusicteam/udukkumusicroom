'use server';

import 'server-only';
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export type MemberProfile = {
  user_id: string;
  email: string | null;
  full_name: string;
  phone: string | null;
  avatar_url: string | null;
  instrument_or_style: string | null;
  experience_level: string | null;
  practice_goals: string | null;
  profile_notes: string | null;
  created_at: string;
};
export type MemberDetails = {
  subscriptions: Array<{ subscription_id: string; package_id: string; status: string; starts_on: string; renews_on: string | null; ends_on: string | null }>;
  packages: Array<{ package_id: string; code: string; name: string }>;
  batchMemberships: Array<{ batch_member_id: string; batch_id: string; starts_on: string; ends_on: string | null }>;
  batches: Array<{ batch_id: string; name: string }>;
  sessions: Array<{ session_id: string; batch_id: string; title: string; starts_at: string; status: string }>;
  memberMeetingUrl: string;
  sessionMeetingLinks: Array<{ session_id: string; join_url: string }>;
};
type Result<T> = { ok: true; data: T } | { ok: false; message: string };

async function getActor() {
  const client = await createClient();
  if (!client) return { ok: false as const, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { ok: false as const, message: 'Sign in again to manage members.' };
  const { data: roles, error: roleError } = await client.from('user_roles').select('role').eq('user_id', user.id);
  if (roleError) return { ok: false as const, message: 'Your team role could not be verified.' };
  const roleSet = new Set((roles ?? []).map(row => String(row.role)));
  if (!roleSet.has('admin')) return { ok: false as const, message: 'Only an administrator can manage member accounts.' };
  return { ok: true as const, client, user, roleSet };
}

export async function listMembers(): Promise<Result<MemberProfile[]>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  const { data, error } = await actor.client.from('profiles')
    .select('user_id,email,full_name,phone,avatar_url,instrument_or_style,experience_level,practice_goals,profile_notes,created_at')
    .order('full_name', { ascending: true });
  if (error) return { ok: false, message: 'Member profiles could not be loaded. Check the profiles RLS policy.' };
  return { ok: true, data: (data ?? []) as MemberProfile[] };
}

export async function getMemberDetails(userId: string): Promise<Result<MemberDetails>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!isUuid(userId)) return { ok: false, message: 'That member could not be found.' };

  const [subscriptions, packages, memberships, batches, sessions, memberLink, sessionLinks] = await Promise.all([
    actor.client.from('subscriptions').select('subscription_id,package_id,status,starts_on,renews_on,ends_on').eq('user_id', userId).order('starts_on', { ascending: false }),
    actor.client.from('packages').select('package_id,code,name').eq('active', true).order('name'),
    actor.client.from('batch_members').select('batch_member_id,batch_id,starts_on,ends_on').eq('user_id', userId).order('starts_on', { ascending: false }),
    actor.client.from('batches').select('batch_id,name').eq('active', true).order('name'),
    actor.client.from('sessions').select('session_id,batch_id,title,starts_at,status').order('starts_at', { ascending: false }).limit(200),
    actor.client.from('member_meeting_links').select('join_url').eq('user_id', userId).eq('provider', 'google_meet').maybeSingle(),
    actor.client.from('participant_session_meetings').select('session_id,join_url').eq('user_id', userId),
  ]);
  if (subscriptions.error || packages.error || memberships.error || batches.error || sessions.error || memberLink.error || sessionLinks.error) {
    return { ok: false, message: 'Member details could not be loaded. Apply migration 0004 and verify the administrator role/RLS policies.' };
  }
  return { ok: true, data: {
    subscriptions: (subscriptions.data ?? []) as MemberDetails['subscriptions'],
    packages: (packages.data ?? []) as MemberDetails['packages'],
    batchMemberships: (memberships.data ?? []) as MemberDetails['batchMemberships'],
    batches: (batches.data ?? []) as MemberDetails['batches'],
    sessions: (sessions.data ?? []) as MemberDetails['sessions'],
    memberMeetingUrl: memberLink.data?.join_url ?? '',
    sessionMeetingLinks: (sessionLinks.data ?? []) as MemberDetails['sessionMeetingLinks'],
  } };
}

export async function updateMemberProfile(input: Pick<MemberProfile, 'user_id' | 'full_name' | 'phone' | 'avatar_url' | 'instrument_or_style' | 'experience_level' | 'practice_goals' | 'profile_notes'>): Promise<Result<MemberProfile>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  const fullName = input.full_name.trim();
  if (!isUuid(input.user_id) || !fullName || fullName.length > 120) return { ok: false, message: 'Enter a member name of 1–120 characters.' };
  for (const value of [input.phone, input.instrument_or_style, input.experience_level, input.practice_goals, input.profile_notes]) {
    if (value && value.length > 1000) return { ok: false, message: 'A profile field is too long (maximum 1,000 characters).' };
  }
  const avatarUrl = clean(input.avatar_url);
  if (avatarUrl && !isHttpsUrl(avatarUrl)) return { ok: false, message: 'Avatar URL must use HTTPS.' };
  const { data, error } = await actor.client.from('profiles').update({
    full_name: fullName,
    phone: clean(input.phone),
    avatar_url: avatarUrl,
    instrument_or_style: clean(input.instrument_or_style),
    experience_level: clean(input.experience_level),
    practice_goals: clean(input.practice_goals),
    profile_notes: clean(input.profile_notes),
  }).eq('user_id', input.user_id)
    .select('user_id,email,full_name,phone,avatar_url,instrument_or_style,experience_level,practice_goals,profile_notes,created_at')
    .maybeSingle();
  if (error || !data) return { ok: false, message: 'The profile could not be saved. Apply migration 0004 and confirm administrator access.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: data as MemberProfile };
}

export async function updateMemberEmail(userId: string, email: string): Promise<Result<{ email: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  const normalizedEmail = email.trim().toLowerCase();
  if (!isUuid(userId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return { ok: false, message: 'Enter a valid email address.' };
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !serviceKey) return { ok: false, message: 'Email changes require the server-only Supabase service key.' };
  try {
    const admin = createSupabaseAdminClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await admin.auth.admin.updateUserById(userId, { email: normalizedEmail });
    if (error) return { ok: false, message: 'The email change could not be requested. Check that the address is available and email confirmation is configured.' };
    revalidatePath('/manage/participants');
    return { ok: true, data: { email: normalizedEmail } };
  } catch {
    return { ok: false, message: 'The email-change service could not be reached.' };
  }
}

export async function saveSubscription(input: {
  user_id: string; subscription_id: string | null; package_id: string; status: 'active' | 'paused' | 'cancelled' | 'expired';
  starts_on: string; renews_on: string | null; ends_on: string | null;
}): Promise<Result<{ subscription_id: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!isUuid(input.user_id) || !isUuid(input.package_id) || !isIsoDate(input.starts_on) ||
      (input.renews_on && !isIsoDate(input.renews_on)) || (input.ends_on && !isIsoDate(input.ends_on)) ||
      (input.ends_on && input.ends_on < input.starts_on)) return { ok: false, message: 'Check the package and membership dates.' };
  const values = { package_id: input.package_id, status: input.status, starts_on: input.starts_on, renews_on: input.renews_on, ends_on: input.ends_on };
  const result = input.subscription_id
    ? await actor.client.from('subscriptions').update(values).eq('subscription_id', input.subscription_id).eq('user_id', input.user_id).select('subscription_id').maybeSingle()
    : await actor.client.from('subscriptions').insert({ ...values, user_id: input.user_id, created_by: actor.user.id }).select('subscription_id').single();
  if (result.error || !result.data) return { ok: false, message: 'Membership could not be saved. Apply migration 0004 and check administrator access.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { subscription_id: result.data.subscription_id } };
}

export async function saveBatchMembership(input: {
  user_id: string; batch_member_id: string | null; batch_id: string; starts_on: string; ends_on: string | null;
}): Promise<Result<{ batch_member_id: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!isUuid(input.user_id) || !isUuid(input.batch_id) || !isIsoDate(input.starts_on) ||
      (input.ends_on && (!isIsoDate(input.ends_on) || input.ends_on < input.starts_on))) return { ok: false, message: 'Check the batch membership dates.' };
  const values = { batch_id: input.batch_id, starts_on: input.starts_on, ends_on: input.ends_on };
  const result = input.batch_member_id
    ? await actor.client.from('batch_members').update(values).eq('batch_member_id', input.batch_member_id).eq('user_id', input.user_id).select('batch_member_id').maybeSingle()
    : await actor.client.from('batch_members').insert({ ...values, user_id: input.user_id }).select('batch_member_id').single();
  if (result.error || !result.data) return { ok: false, message: 'Batch assignment could not be saved. Check the batch-members RLS policy.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { batch_member_id: result.data.batch_member_id } };
}

export async function saveMemberMeetingUrl(userId: string, rawUrl: string): Promise<Result<{ join_url: string | null }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!isUuid(userId)) return { ok: false, message: 'That member could not be found.' };
  const joinUrl = clean(rawUrl);
  if (joinUrl && !isGoogleMeetUrl(joinUrl)) return { ok: false, message: 'Enter a valid HTTPS Google Meet link.' };
  const query = joinUrl
    ? await actor.client.from('member_meeting_links').upsert({ user_id: userId, provider: 'google_meet', join_url: joinUrl, created_by: actor.user.id }, { onConflict: 'user_id,provider' }).select('join_url').single()
    : await actor.client.from('member_meeting_links').delete().eq('user_id', userId).eq('provider', 'google_meet');
  if (query.error) return { ok: false, message: 'The member meeting link could not be saved. Apply migration 0004 and check administrator access.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { join_url: joinUrl } };
}

export async function saveSessionMeetingUrl(userId: string, sessionId: string, rawUrl: string): Promise<Result<{ join_url: string | null }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!isUuid(userId) || !isUuid(sessionId)) return { ok: false, message: 'That member or session could not be found.' };
  const joinUrl = clean(rawUrl);
  if (joinUrl && !isGoogleMeetUrl(joinUrl)) return { ok: false, message: 'Enter a valid HTTPS Google Meet link.' };
  const query = joinUrl
    ? await actor.client.from('participant_session_meetings').upsert({ user_id: userId, session_id: sessionId, provider: 'google_meet', join_url: joinUrl, created_by: actor.user.id }, { onConflict: 'session_id,user_id' }).select('join_url').single()
    : await actor.client.from('participant_session_meetings').delete().eq('user_id', userId).eq('session_id', sessionId);
  if (query.error) return { ok: false, message: 'The session-specific meeting link could not be saved. Apply migration 0004 and check administrator access.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: { join_url: joinUrl } };
}

export async function resendMemberInvitation(email: string): Promise<Result<{ email: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return { ok: false, message: 'Enter a valid email address.' };
  const baseUrl = process.env.APP_BASE_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!baseUrl) return { ok: false, message: 'The application base URL is not configured for secure invite links.' };
  const { error } = await actor.client.auth.resend({
    type: 'signup',
    email: normalizedEmail,
    options: { emailRedirectTo: `${baseUrl.replace(/\/$/, '')}/auth/confirm?next=%2Flogin%2Fupdate-password` },
  });
  if (error) return { ok: false, message: 'A new setup email could not be sent. Supabase only resends signup links for accounts still awaiting confirmation; for an already-confirmed account, ask the member to use password reset.' };
  return { ok: true, data: { email: normalizedEmail } };
}

export async function inviteMember(email: string, fullName: string): Promise<Result<{ email: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedName = fullName.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return { ok: false, message: 'Enter a valid email address.' };
  if (!normalizedName || normalizedName.length > 120) return { ok: false, message: 'Enter a member name of 1–120 characters.' };

  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !serviceKey) return { ok: false, message: 'Member invitations need the server-only Supabase service key configured by the administrator.' };
  const baseUrl = process.env.APP_BASE_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!baseUrl) return { ok: false, message: 'The application base URL is not configured for secure invite links.' };

  try {
    const admin = createSupabaseAdminClient(projectUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    const { error } = await admin.auth.admin.inviteUserByEmail(normalizedEmail, {
      data: { full_name: normalizedName },
      redirectTo: `${baseUrl.replace(/\/$/, '')}/auth/confirm?next=%2Flogin%2Fupdate-password`,
    });
    if (error) return { ok: false, message: 'The invitation could not be sent. Check that the address is not already registered and that Supabase email delivery is configured.' };
    revalidatePath('/manage/participants');
    return { ok: true, data: { email: normalizedEmail } };
  } catch {
    return { ok: false, message: 'The invitation service could not be reached. Try again or contact the administrator.' };
  }
}

function clean(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed || null;
}
function isUuid(value: string | null): boolean {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}
function isHttpsUrl(value: string): boolean {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}
function isGoogleMeetUrl(value: string): boolean {
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && parsed.hostname === 'meet.google.com'; } catch { return false; }
}
