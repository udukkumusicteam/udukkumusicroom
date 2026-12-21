import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const allowedDestinations = new Set(['/login/update-password', '/login', '/login?approval=pending']);

// The dev server binds to 0.0.0.0, but that is a bind address, not a usable
// browser destination. Normalize callback redirects for locally generated links.
function redirectUrl(request: NextRequest, path: string): URL {
  const destination = new URL(path, request.url);
  if (destination.hostname === '0.0.0.0') destination.hostname = 'localhost';
  return destination;
}

/** Exchange Supabase email OTP/PKCE codes on the server so the recovery session is
 * written into the SSR cookies before the password form is rendered. */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const requestedNext = url.searchParams.get('next') ?? '/login/update-password';
  const destination = allowedDestinations.has(requestedNext) ? requestedNext : '/login/update-password';
  const code = url.searchParams.get('code');
  const tokenHash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const supabase = await createClient();

  if (!supabase) {
    return NextResponse.redirect(redirectUrl(request, '/login/reset?error=configuration'));
  }

  let error: { message: string } | null = null;
  if (code) {
    ({ error } = await supabase.auth.exchangeCodeForSession(code));
  } else if (tokenHash && ['recovery', 'signup', 'invite', 'email', 'email_change', 'magiclink'].includes(type ?? '')) {
    ({ error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type as 'recovery' | 'signup' | 'invite' | 'email' | 'email_change' | 'magiclink' }));
  } else {
    error = { message: 'The confirmation link is incomplete.' };
  }

  if (error) {
    return NextResponse.redirect(redirectUrl(request, '/login/reset?error=link_expired'));
  }
  return NextResponse.redirect(redirectUrl(request, destination));
}
