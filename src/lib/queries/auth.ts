'use client';

import { createClient } from '@/lib/supabase/browser';

export type PortalAudience = 'member' | 'team';
export type SignInResult = { ok: true; destination: '/room' | '/manage' } | { ok: false; message: string };

/** Sign in through the browser's Supabase client so its SSR-compatible session cookies are persisted.
 * Portal roles are checked by middleware on the protected destination, not by this client query.
 */
export async function signInToPortal(email: string, password: string, audience: PortalAudience): Promise<SignInResult> {
  const client = createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured. Please contact the portal administrator.' };
  if (audience !== 'member' && audience !== 'team') return { ok: false, message: 'Choose a valid portal and try again.' };
  if (!email.trim() || !password) return { ok: false, message: 'Enter your email address and password.' };

  try {
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      const detail = error.message.toLowerCase();
      if (detail.includes('invalid login credentials') || detail.includes('email not confirmed')) {
        return { ok: false, message: 'Email or password is incorrect, or the account email needs confirmation. Check the account in Supabase and try again.' };
      }
      if (detail.includes('too many requests')) return { ok: false, message: 'Too many sign-in attempts. Please wait a few minutes and try again.' };
      return { ok: false, message: 'Supabase could not complete sign-in. Check the project configuration and try again.' };
    }
    if (audience === 'member') {
      const { data: { user } } = await client.auth.getUser();
      if (user) {
        const { data: roles } = await client.from('user_roles').select('role').eq('user_id',user.id);
        if (!(roles??[]).some(row=>row.role==='member')) {
          const { data: request } = await client.from('client_account_approval_requests').select('request_status').eq('user_id',user.id).maybeSingle();
          await client.auth.signOut();
          if (request?.request_status==='pending') return {ok:false,message:'Your email is verified. Your member account is waiting for Udukku team approval.'};
          if (request?.request_status==='rejected') return {ok:false,message:'Your member account request was not approved. Please contact the Udukku team.'};
          return {ok:false,message:'This account does not have member portal access. Contact the Udukku team.'};
        }
      }
    }
    return { ok: true, destination: audience === 'team' ? '/manage' : '/room' };
  } catch {
    return { ok: false, message: 'Could not connect to secure sign-in. Check your connection and try again.' };
  }
}

export async function signOutFromPortal(): Promise<void> {
  const client = createClient();
  if (!client) return;
  try { await client.auth.signOut(); } catch { /* Always clear the local route; middleware enforces the next request. */ }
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
