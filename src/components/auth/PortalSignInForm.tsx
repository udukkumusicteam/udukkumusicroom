'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { signInToPortal } from '@/lib/queries/auth';

type Props = { audience: 'member' | 'team' };

export function PortalSignInForm({ audience }: Props) {
  const router = useRouter();
  const [reveal, setReveal] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const team = audience === 'team';
  const previewAvailable = !process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const result = await signInToPortal(String(form.get('email') ?? ''), String(form.get('password') ?? ''), audience);
    if (!result.ok) {
      setMessage(result.message);
      setBusy(false);
      return;
    }
    router.replace(result.destination);
    router.refresh();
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
    {previewAvailable && team && <Link className="login-preview-link" href="/manage">Open team portal <ArrowRight size={14} /></Link>}
  </>;
}
