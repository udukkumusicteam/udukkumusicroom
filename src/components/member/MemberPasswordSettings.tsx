'use client';

import { FormEvent, useState } from 'react';
import { updatePassword } from '@/lib/queries/auth';

export function MemberPasswordSettings() {
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();setMessage('');
    const element=event.currentTarget;
    const form=new FormData(element);
    const password=String(form.get('new_password')??'');
    const confirmation=String(form.get('confirm_password')??'');
    if(password!==confirmation){setMessage('The passwords do not match.');return;}
    setBusy(true);
    try {
      const result=await updatePassword(password);
      setMessage(result.message);
      if(result.ok)element.reset();
    } catch {setMessage('Password could not be changed. Please try again.');}
    finally {setBusy(false);}
  }
  return <form className="member-password-form" onSubmit={submit}>
    <label htmlFor="member-new-password">New password</label><input id="member-new-password" name="new_password" type="password" required minLength={8} autoComplete="new-password" />
    <label htmlFor="member-confirm-password">Confirm new password</label><input id="member-confirm-password" name="confirm_password" type="password" required minLength={8} autoComplete="new-password" />
    <button className="secondary-button" type="submit" disabled={busy}>{busy?'Saving…':'Change password'}</button>
    {message&&<p className="login-message" role="status">{message}</p>}
  </form>;
}
