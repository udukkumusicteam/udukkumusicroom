'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { requestPasswordReset } from '@/lib/queries/auth';

export default function ResetPasswordPage() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const error = new URLSearchParams(window.location.search).get('error');
    if (error === 'link_expired') setMessage('That reset link is invalid or expired. Enter your email below to request a fresh one.');
    if (error === 'configuration') setMessage('Secure sign-in is not configured. Please contact the Udukku team.');
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const email = String(new FormData(event.currentTarget).get('email') ?? '');
    const result = await requestPasswordReset(email, `${window.location.origin}/auth/confirm?next=%2Flogin%2Fupdate-password`);
    setMessage(result.message);
    setBusy(false);
  }
  return <main className="login-page"><section className="login-panel reset-panel"><div className="login-form-wrap"><span className="section-kicker">ACCOUNT HELP</span><h2>Reset your password</h2><p className="login-intro">Enter the email address associated with your account.</p><form onSubmit={submit}><label htmlFor="reset-email">Email address</label><input id="reset-email" type="email" name="email" required autoComplete="email" placeholder="you@example.com" /><button className="login-submit" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>{message && <p className="login-message" role="status">{message}</p>}</form><Link className="forgot-link" href="/login">Back to sign in</Link></div></section></main>;
}
