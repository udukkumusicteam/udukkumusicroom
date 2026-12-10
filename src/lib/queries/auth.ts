import { createClient } from '@/lib/supabase/browser';

export type PortalAudience = 'member' | 'team';
export type SignInResult = { ok: true; destination: '/room' | '/manage' } | { ok: false; message: string };

export async function signInToPortal(email: string, password: string, audience: PortalAudience): Promise<SignInResult> {
  const client = createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured. Please contact the portal administrator.' };
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { ok: false, message: error?.message ?? 'Sign-in could not be completed. Check your details and try again.' };

  const { data: roles, error: roleError } = await client.from('user_roles').select('role').eq('user_id', data.user.id);
  const validRole = (roles ?? []).some(row => audience === 'team'
    ? ['admin', 'finance', 'facilitator'].includes(String(row.role))
    : String(row.role) === 'member');
  if (roleError || !validRole) {
    await client.auth.signOut();
    return { ok: false, message: roleError ? `Your access role could not be checked (Supabase error code ${roleError.code || 'unknown'}). Contact the Udukku team.` : 'This account is not assigned to this portal.' };
  }
  return { ok: true, destination: audience === 'team' ? '/manage' : '/room' };
}

export async function signOutFromPortal(): Promise<void> {
  const client = createClient();
  if (!client) return;
  try { await client.auth.signOut(); } catch { /* Always clear the local route; middleware will enforce the next request. */ }
}

export async function updatePassword(password: string): Promise<{ ok: boolean; message: string }> {
  const client = createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured.' };
  const { error } = await client.auth.updateUser({ password });
  return error ? { ok: false, message: 'Password could not be updated. The reset link may have expired.' } : { ok: true, message: 'Password updated. You can now sign in.' };
}

export async function requestPasswordReset(email: string, redirectTo: string): Promise<{ ok: boolean; message: string }> {
  const client = createClient();
  if (!client) return { ok: false, message: 'Password reset is unavailable until secure sign-in is configured.' };
  const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
  return error
    ? { ok: false, message: 'The reset request could not be sent. Please try again or contact the Udukku team.' }
    : { ok: true, message: 'If this address has an account, password-reset instructions will be sent.' };
}
