import Image from 'next/image';
import { ClientSignupForm } from '@/components/auth/ClientSignupForm';

export default function ClientSignupPage() {
  return <main className="login-page"><section className="login-art"><div className="login-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={150} height={40}/></div><div className="login-art-copy"><span className="section-kicker">UDUKKU MUSIC ROOM</span><h1>Your music.<br/>Your <em>room.</em></h1><p>Create a member account and request access to the Music Room.</p></div><div className="login-art-footer">Music belongs to everyone.</div></section><section className="login-panel"><div className="login-form-wrap"><div className="login-small-logo"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={130} height={35}/></div><span className="section-kicker">NEW MEMBER</span><h2>Create your account</h2><p className="login-intro">Verify your email, then the Udukku team will review your request. Member access is enabled after approval.</p><ClientSignupForm/></div><div className="login-panel-footer">© Udukku Music</div></section></main>;
}
