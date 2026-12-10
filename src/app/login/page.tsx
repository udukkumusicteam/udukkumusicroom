'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Music2 } from 'lucide-react';

export default function LoginPage() {
  const [message, setMessage] = useState('');
  const [reveal, setReveal] = useState(false);
  return <main className="login-page">
    <section className="login-art"><div className="login-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={150} height={40} /></div><div className="login-art-copy"><span className="section-kicker">UDUKKU MUSIC ROOM</span><h1>The room is open.<br />Your <em>riyaz</em> is waiting.</h1><p>A monthly online practice community built around consistency, accountability and a supportive room.</p><div className="login-art-note"><Music2 size={18} /><span>Bring your own practice.<br />Move at your own pace.</span></div></div><div className="login-art-footer">Music belongs to everyone.</div></section>
    <section className="login-panel"><div className="login-form-wrap"><div className="login-small-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={130} height={35} /></div><span className="section-kicker">WELCOME BACK</span><h2>Sign in to your room</h2><p className="login-intro">Use your Udukku Music Room account details.</p><form onSubmit={event => { event.preventDefault(); setMessage('Sign-in is not available yet. Please check back soon.'); }}><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" required placeholder="you@example.com" /><div className="password-row"><label htmlFor="password">Password</label><button type="button" onClick={() => setReveal(!reveal)}>{reveal ? 'Hide' : 'Show'}</button></div><input id="password" name="password" type={reveal ? 'text' : 'password'} autoComplete="current-password" required placeholder="Enter your password" /><button className="login-submit" type="submit">Sign in <ArrowRight size={16} /></button>{message && <p className="login-message" role="status">{message}</p>}</form><button className="forgot-link" onClick={() => setMessage('Password reset will be available with account sign-in.')}>Forgot password?</button><div className="login-divider"><span /> <small>UDUKKU MUSIC ROOM</small> <span /></div><p className="login-help">Need help accessing your account? <a href="mailto:udukku.music@gmail.com">Contact the Udukku team</a></p><Link className="team-link" href="/manage">Udukku team portal <ArrowRight size={14} /></Link></div><div className="login-panel-footer">© Udukku Music</div></section>
  </main>;
}
