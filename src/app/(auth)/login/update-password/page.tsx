'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/browser';
import { updatePassword } from '@/lib/queries/auth';

export default function UpdatePasswordPage() {
  const [message, setMessage] = useState('Checking your secure reset link…');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;
    async function verifyRecoverySession() {
      const client = createClient();
      if (!client) {
        if (mounted) setMessage('Secure sign-in is not configured. Please contact the Udukku team.');
        return;
      }
      const params = new URLSearchParams(window.location.search);
      if (params.has('error') || params.has('error_description')) {
        if (mounted) setMessage('This reset link is invalid or has expired. Request a new password-reset link.');
        return;
      }
      const { data, error } = await client.auth.getSession();
      if (!mounted) return;
      if (error || !data.session) {
        setMessage('This reset link is invalid or has expired. Request a new password-reset link.');
        return;
      }
      setReady(true);
      setMessage('Choose a new password for your account.');
    }
    void verifyRecoverySession();
    return () => { mounted = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    if (password !== confirmation) { setMessage('The passwords do not match.'); return; }
    setBusy(true);
    const result = await updatePassword(password);
    setMessage(result.message);
    if (result.ok) setReady(false);
    setBusy(false);
  }

  return <main className="login-page"><section className="login-panel reset-panel"><div className="login-form-wrap"><span className="section-kicker">ACCOUNT HELP</span><h2>Choose a new password</h2><p className="login-intro">{message}</p>{ready && <form onSubmit={submit}><label htmlFor="new-password">New password</label><input id="new-password" type="password" name="password" required minLength={8} autoComplete="new-password" /><label htmlFor="confirm-password">Confirm new password</label><input id="confirm-password" type="password" name="confirmation" required minLength={8} autoComplete="new-password" /><button className="login-submit" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button></form>}{!ready && message.toLowerCase().includes('expired') && <Link className="forgot-link" href="/login/reset">Request a new reset link</Link>}<Link className="forgot-link" href="/login">Back to sign in</Link></div></section></main>;
}
