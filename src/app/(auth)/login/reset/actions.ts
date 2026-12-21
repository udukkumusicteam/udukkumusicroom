'use server';

import { createClient } from '@/lib/supabase/server';

type ResetResult = { ok: boolean; message: string };

export async function requestPasswordReset(email: string): Promise<ResetResult> {
  const normalizedEmail = email.trim();
  if (!normalizedEmail || normalizedEmail.length > 254) {
    return { ok: false, message: 'Enter a valid email address.' };
  }

  // Never construct email redirect links from the browser Host header. In
  // development that header can be 0.0.0.0, which recipients cannot open.
  const configuredBase = process.env.APP_BASE_URL || (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : '');
  if (!configuredBase) return { ok: false, message: 'Password reset is not configured. Contact the portal administrator.' };

  let base: URL;
  try {
    base = new URL(configuredBase);
  } catch {
    return { ok: false, message: 'Password reset is not configured with a valid application URL.' };
  }
  if (base.hostname === '0.0.0.0') base.hostname = 'localhost';
  if (process.env.NODE_ENV === 'production' && base.protocol !== 'https:') {
    return { ok: false, message: 'Password reset requires a secure HTTPS application URL.' };
  }

  const supabase = await createClient();
  if (!supabase) return { ok: false, message: 'Password reset is unavailable until secure sign-in is configured.' };

  const redirectTo = new URL('/auth/confirm?next=%2Flogin%2Fupdate-password', base).toString();
  const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, { redirectTo });
  return error
    ? { ok: false, message: 'The reset request could not be sent. Please try again or contact the Udukku team.' }
    : { ok: true, message: 'If this address has an account, password-reset instructions will be sent.' };
}
