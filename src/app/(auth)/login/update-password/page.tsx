'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { updatePassword } from '@/lib/queries/auth';

export default function UpdatePasswordPage() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password') ?? '');
    const confirmation = String(form.get('confirmation') ?? '');
    if (password !== confirmation) { setMessage('The passwords do not match.'); return; }
    setBusy(true);
    const result = await updatePassword(password);
    setMessage(result.message);
    setBusy(false);
  }
  return <main className="login-page"><section className="login-panel reset-panel"><div className="login-form-wrap"><span className="section-kicker">ACCOUNT HELP</span><h2>Choose a new password</h2><p className="login-intro">Use the secure link sent to your email to update your account password.</p><form onSubmit={submit}><label htmlFor="new-password">New password</label><input id="new-password" type="password" name="password" required minLength={8} autoComplete="new-password" /><label htmlFor="confirm-password">Confirm new password</label><input id="confirm-password" type="password" name="confirmation" required minLength={8} autoComplete="new-password" /><button className="login-submit" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>{message && <p className="login-message" role="status">{message}</p>}</form><Link className="forgot-link" href="/login">Back to sign in</Link></div></section></main>;
}
