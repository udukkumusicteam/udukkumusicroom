'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { signInToPortal } from '@/lib/queries/auth';

type Props = { audience: 'member' | 'team'; initialMessage?: string };

export function PortalSignInForm({ audience, initialMessage = '' }: Props) {
  const [reveal, setReveal] = useState(false);
  const [message, setMessage] = useState(initialMessage);
  useEffect(() => { if (initialMessage) setMessage(initialMessage); }, [initialMessage]);
  const [busy, setBusy] = useState(false);
  const team = audience === 'team';
  const previewAvailable = process.env.NODE_ENV !== 'production' && !process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const form = new FormData(event.currentTarget);
    setBusy(true);
    let timeoutId: number | undefined;
    try {
      const result = await Promise.race([
        signInToPortal(String(form.get('email') ?? ''), String(form.get('password') ?? ''), audience),
        new Promise<Awaited<ReturnType<typeof signInToPortal>>>(resolve => {
          timeoutId = window.setTimeout(() => resolve({ ok: false, message: 'Secure sign-in is taking too long. Check the connection and try again.' }), 15_000);
        }),
      ]);
      if (!result.ok) {
        setMessage(result.message);
        setBusy(false);
        return;
      }
      // Full navigation lets middleware verify the just-written auth cookies before rendering the protected route.
      window.location.assign(result.destination);
    } catch {
      setMessage('Could not complete sign-in. Check the connection and try again.');
      setBusy(false);
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    }
  }

  return <>
    <div className="portal-switch" aria-label="Choose portal">
      <Link className={!team ? 'selected' : ''} aria-current={!team ? 'page' : undefined} href="/login">Member</Link>
      <Link className={team ? 'selected' : ''} aria-current={team ? 'page' : undefined} href="/login/team">Udukku team</Link>
    </div>
    <form onSubmit={submit}>
      <label htmlFor="portal-email">Email address</label>
      <input id="portal-email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" />
      <div className="password-row"><label htmlFor="portal-password">Password</label><button type="button" onClick={() => setReveal(value => !value)}>{reveal ? 'Hide' : 'Show'}</button></div>
      <input id="portal-password" name="password" type={reveal ? 'text' : 'password'} autoComplete="current-password" required placeholder="Enter your password" />
      <button className="login-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : team ? 'Sign in to team portal' : 'Sign in'} <ArrowRight size={16} /></button>
      {message && <p className="login-message" role="alert">{message}</p>}
    </form>
    <Link className="forgot-link" href="/login/reset">Forgot password?</Link>
    {!team&&<Link className="forgot-link" href="/login/signup">New to Udukku? Create a member account</Link>}
    {previewAvailable && team && <Link className="login-preview-link" href="/manage">Open team portal <ArrowRight size={14} /></Link>}
  </>;
}
