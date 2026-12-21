'use server';

import 'server-only';
import { createClient as createAdminClient } from '@supabase/supabase-js';

type SignupResult = { ok: true; message: string } | { ok: false; message: string };

export async function submitClientSignup(input: {
  fullName: string;
  email: string;
  password: string;
}): Promise<SignupResult> {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (fullName.length < 2 || fullName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || input.password.length < 8) {
    return { ok: false, message: 'Enter a valid name, email address, and password of at least 8 characters.' };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    return { ok: false, message: 'Account registration is not configured. Please contact the Udukku team.' };
  }

  const admin = createAdminClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: fullName, client_self_signup: true },
  });
  if (error) {
    if (error.code === 'email_exists' || /already been registered|already exists/i.test(error.message)) {
      return { ok: false, message: 'An account already exists for this email. Sign in or reset its password.' };
    }
    return { ok: false, message: 'Your account request could not be submitted. Please try again or contact the Udukku team.' };
  }

  return { ok: true, message: 'Account request received. Email verification is skipped; the Udukku team must approve your account before you can sign in.' };
}
