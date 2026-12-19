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
  instrument_or_style: string | null;
  experience_level: string | null;
  practice_goals: string | null;
  created_at: string;
};
type Result<T> = { ok: true; data: T } | { ok: false; message: string };

async function getActor() {
  const client = await createClient();
  if (!client) return { ok: false as const, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { ok: false as const, message: 'Sign in again to manage members.' };
  const { data: roles, error: roleError } = await client.from('user_roles').select('role').eq('user_id', user.id);
  if (roleError) return { ok: false as const, message: 'Your team role could not be verified.' };
  return { ok: true as const, client, user, roles: new Set((roles ?? []).map(row => String(row.role))) };
}

export async function listMembers(): Promise<Result<MemberProfile[]>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!actor.roles.has('admin') && !actor.roles.has('facilitator')) {
    return { ok: false, message: 'Your role is not allowed to view participant profiles.' };
  }
  const { data, error } = await actor.client.from('profiles')
    .select('user_id,email,full_name,phone,instrument_or_style,experience_level,practice_goals,created_at')
    .order('full_name', { ascending: true });
  if (error) return { ok: false, message: 'Member profiles could not be loaded. Check the profiles RLS policy.' };
  return { ok: true, data: (data ?? []) as MemberProfile[] };
}

export async function updateMemberProfile(input: Pick<MemberProfile, 'user_id' | 'full_name' | 'phone' | 'instrument_or_style' | 'experience_level' | 'practice_goals'>): Promise<Result<MemberProfile>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!actor.roles.has('admin')) return { ok: false, message: 'Only an administrator can edit member profiles.' };
  const fullName = input.full_name.trim();
  if (!input.user_id || !fullName || fullName.length > 120) return { ok: false, message: 'Enter a member name of 1–120 characters.' };
  for (const value of [input.phone, input.instrument_or_style, input.experience_level, input.practice_goals]) {
    if (value && value.length > 500) return { ok: false, message: 'A profile field is too long.' };
  }
  const { data, error } = await actor.client.from('profiles').update({
    full_name: fullName,
    phone: clean(input.phone),
    instrument_or_style: clean(input.instrument_or_style),
    experience_level: clean(input.experience_level),
    practice_goals: clean(input.practice_goals),
  }).eq('user_id', input.user_id)
    .select('user_id,email,full_name,phone,instrument_or_style,experience_level,practice_goals,created_at')
    .maybeSingle();
  if (error || !data) return { ok: false, message: 'The profile could not be saved. Confirm you have administrator access.' };
  revalidatePath('/manage/participants');
  return { ok: true, data: data as MemberProfile };
}

export async function inviteMember(email: string, fullName: string): Promise<Result<{ email: string }>> {
  const actor = await getActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  if (!actor.roles.has('admin')) return { ok: false, message: 'Only an administrator can invite members.' };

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
    const admin = createSupabaseAdminClient(projectUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await admin.auth.admin.inviteUserByEmail(normalizedEmail, {
      data: { full_name: normalizedName },
      redirectTo: `${baseUrl.replace(/\/$/, '')}/login/update-password`,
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
