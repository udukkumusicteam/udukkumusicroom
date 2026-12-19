import Image from 'next/image';
import { Music2 } from 'lucide-react';
import { PortalSignInForm } from '@/components/auth/PortalSignInForm';
import { getPortalAuthErrorMessage } from '@/lib/format/auth-error';

type Props = { searchParams: Promise<{ error?: string }> };

export default async function TeamLoginPage({ searchParams }: Props) {
  const { error } = await searchParams;
  const initialMessage = getPortalAuthErrorMessage(error);
  return <main className="login-page">
    <section className="login-art"><div className="login-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={150} height={40} /></div><div className="login-art-copy"><span className="section-kicker">UDUKKU MUSIC ROOM · TEAM</span><h1>Welcome to the<br />team <em>workspace</em>.</h1><p>A secure sign-in to the Udukku team portal.</p><div className="login-art-note"><Music2 size={18} /><span>Team workspace.<br />Access follows your assigned role.</span></div></div><div className="login-art-footer">Music belongs to everyone.</div></section>
    <section className="login-panel"><div className="login-form-wrap"><div className="login-small-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={130} height={35} /></div><span className="section-kicker">TEAM ACCESS</span><h2>Sign in to the team portal</h2><p className="login-intro">Use the account assigned to your Udukku team role.</p><PortalSignInForm audience="team" initialMessage={initialMessage} /></div><div className="login-panel-footer">© Udukku Music</div></section>
  </main>;
}
