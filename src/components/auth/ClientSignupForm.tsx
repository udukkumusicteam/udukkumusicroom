'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { submitClientSignup } from '@/app/(auth)/login/signup/actions';

export function ClientSignupForm() {
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setBusy(true);setMessage('');
    const element=event.currentTarget;
    const form=new FormData(element);
    const fullName=String(form.get('full_name')??'').trim();
    const email=String(form.get('email')??'').trim().toLowerCase();
    const password=String(form.get('password')??'');
    const confirmation=String(form.get('confirmation')??'');
    if(password!==confirmation){setMessage('The passwords do not match.');setBusy(false);return;}
    try {
      const result=await submitClientSignup({fullName,email,password});
      setMessage(result.message);
      if(result.ok)element.reset();
    } catch {setMessage('The account request could not be submitted. Please try again.');}
    finally {setBusy(false);}
  }
  return <form onSubmit={submit}>
    <label htmlFor="signup-name">Full name</label><input id="signup-name" name="full_name" required minLength={2} maxLength={120} autoComplete="name" />
    <label htmlFor="signup-email">Email address</label><input id="signup-email" name="email" type="email" required maxLength={254} autoComplete="email" />
    <label htmlFor="signup-password">Create password</label><input id="signup-password" name="password" type="password" required minLength={8} autoComplete="new-password" />
    <label htmlFor="signup-confirmation">Confirm password</label><input id="signup-confirmation" name="confirmation" type="password" required minLength={8} autoComplete="new-password" />
    <button className="login-submit" type="submit" disabled={busy}>{busy?'Submitting…':'Create account'}</button>
    {message&&<p className="login-message" role="status">{message}</p>}
    <Link className="forgot-link" href="/login">Already have an account? Sign in</Link>
  </form>;
}
