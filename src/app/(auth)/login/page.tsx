import Image from 'next/image';
import { Music2 } from 'lucide-react';
import { PortalSignInForm } from '@/components/auth/PortalSignInForm';
import { getPortalAuthErrorMessage } from '@/lib/format/auth-error';

type Props = { searchParams: Promise<{ error?: string; approval?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { error, approval } = await searchParams;
  const initialMessage = getPortalAuthErrorMessage(error);
  return <main className="login-page">
    <section className="login-art"><div className="login-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={150} height={40} /></div><div className="login-art-copy"><span className="section-kicker">UDUKKU MUSIC ROOM</span><h1>The room is open.<br />Your <em>riyaz</em> is waiting.</h1><p>A monthly online practice community built around consistency, accountability and a supportive room.</p><div className="login-art-note"><Music2 size={18} /><span>Bring your own practice.<br />Move at your own pace.</span></div></div><div className="login-art-footer">Music belongs to everyone.</div></section>
    <section className="login-panel"><div className="login-form-wrap"><div className="login-small-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={130} height={35} /></div><span className="section-kicker">WELCOME BACK</span><h2>Sign in to your room</h2><p className="login-intro">Use your Udukku Music Room account details.</p>{approval==='pending'&&<p className="login-message" role="status">Email verified. Your member account is waiting for Udukku team approval; you’ll be able to sign in once approved.</p>}<PortalSignInForm audience="member" initialMessage={initialMessage} /><p className="login-help">Need help accessing your account? <a href="mailto:udukku.music@gmail.com">Contact the Udukku team</a></p></div><div className="login-panel-footer">© Udukku Music</div></section>
  </main>;
}
