'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Activity, ArrowRight, Bell, CalendarDays, ChevronDown, CircleHelp,
  Clock3, Headphones, Home, LogOut, Menu, Music2, Play, Settings2, Sparkles,
  Users, WalletCards, X,
} from 'lucide-react';

type NavItem = { label: string; icon: typeof Home };
const navItems: NavItem[] = [
  { label: 'Home', icon: Home }, { label: 'My Progress', icon: Activity },
  { label: 'My Sessions', icon: CalendarDays }, { label: 'Rewards', icon: WalletCards },
  { label: 'Community', icon: Users }, { label: 'Profile', icon: Settings2 },
];
const memberPaths: Record<string, string> = {
  Home: '/room', 'My Progress': '/room/progress', 'My Sessions': '/room/sessions',
  Rewards: '/room/rewards', Community: '/room/community', Profile: '/room/profile',
};

function EmptyNotice({ children }: { children: React.ReactNode }) {
  return <div className="empty-notice"><span className="empty-icon"><Music2 size={18} /></span><p>{children}</p></div>;
}

function PageIntro({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="page-intro"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>;
}

function ContentPage({ active, notify, navigate }: { active: string; notify: (message: string) => void; navigate: (page: string) => void }) {
  if (active === 'My Progress') return <>
    <PageIntro eyebrow="YOUR MUSICAL JOURNEY" title="My progress" description="A place to notice the practice you make time for, at your own pace." />
    <div className="inner-grid">
      <section className="card wide-card"><div className="card-top"><div><div className="section-kicker">ATTENDANCE</div><h2>Your practice calendar</h2></div></div><EmptyNotice>Your attendance history will appear here. Streaks count verified attendance on your scheduled days only.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">YOUR STREAKS</div><h2>Consistency, one session at a time</h2><EmptyNotice>Current and longest streaks need verified attendance records.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">YOUR PRACTICE</div><h2>Personal goals</h2><p className="body-copy">Set your own musical intentions and work at your own pace.</p><button className="secondary-button" onClick={() => notify('Personal goals can be managed from your profile.')}>Manage personal goals <ArrowRight size={15} /></button></section>
      <section className="card wide-card"><div className="section-kicker">YOUR OWN MUSICAL GOALS</div><h2>What would you like to make time for?</h2><p className="body-copy">Bring any instrument or style to the Music Room and work at your own pace.</p><button className="secondary-button" onClick={() => notify('Personal goals can be saved when your member profile is connected.')}>Add a personal goal <ArrowRight size={15} /></button><p className="micro-note">Goal saving is a prototype action and does not store information yet.</p></section>
    </div>
  </>;

  if (active === 'My Sessions') return <>
    <PageIntro eyebrow="YOUR PRACTICE SPACE" title="My sessions" description="Your assigned Music Room schedule and meeting details will live here." />
    <section className="card section-card"><div className="card-top"><div><div className="section-kicker">UPCOMING</div><h2>Next sessions</h2></div><CalendarDays size={20} className="section-icon" /></div><EmptyNotice>Your schedule will appear here once your batch sessions are confirmed.</EmptyNotice></section>
    <section className="card section-card"><div className="card-top"><div><div className="section-kicker">PAST PRACTICE</div><h2>Completed sessions</h2></div><Clock3 size={20} className="section-icon" /></div><EmptyNotice>Your attendance and time in the room will appear here after each verified session.</EmptyNotice></section>
  </>;

  if (active === 'Rewards') return <>
    <PageIntro eyebrow="RECOGNISING CONSISTENCY" title="Rewards" description="The UMR brochure sets out monthly cashback bands for Habit packages." />
    <section className="card section-card cashback-hold"><div className="card-top"><div><div className="section-kicker">YOUR CASHBACK</div><h2>Monthly eligibility</h2></div><WalletCards size={21} className="section-icon" /></div><p className="body-copy">Your personal attendance and cashback summary will appear after your valid sessions are verified for the month.</p><EmptyNotice>No personal cashback calculation is available yet.</EmptyNotice></section>
    <section className="card section-card cashback-table-card"><div className="section-kicker">UMR BROCHURE</div><h2>Package attendance bands</h2><p className="body-copy">Refund rates are applied to the package’s monthly fee.</p><div className="cashback-package-grid">
      <article className="cashback-package"><div className="cashback-package-head"><strong>Habit 8-Day</strong><span>₹799 / month</span></div><div className="cashback-band"><span>0–4 sessions</span><strong>No refund</strong></div><div className="cashback-band"><span>5–6 sessions</span><strong>50% refund</strong></div><div className="cashback-band"><span>7–8 sessions</span><strong>90% refund</strong></div></article>
      <article className="cashback-package"><div className="cashback-package-head"><strong>Habit 12-Day</strong><span>₹999 / month</span></div><div className="cashback-band"><span>0–6 sessions</span><strong>No refund</strong></div><div className="cashback-band"><span>7–10 sessions</span><strong>50% refund</strong></div><div className="cashback-band"><span>11–12 sessions</span><strong>90% refund</strong></div></article>
      <article className="cashback-package"><div className="cashback-package-head"><strong>Habit 24-Day</strong><span>₹1,899 / month</span></div><div className="cashback-band"><span>0–12 sessions</span><strong>No refund</strong></div><div className="cashback-band review-band"><span>13 sessions</span><strong>Manual review</strong></div><div className="cashback-band"><span>14–20 sessions</span><strong>50% refund</strong></div><div className="cashback-band"><span>21–24 sessions</span><strong>90% refund</strong></div></article>
    </div><p className="cashback-validity">A valid session requires facilitator-recorded attendance and at least 40 minutes with video on, using the stricter end of the brochure’s stated 35–40-minute range.</p></section>
    <section className="card section-card"><div className="section-kicker">REFERRALS</div><h2>Referral details</h2><p className="body-copy">The brochure describes a week free for a referral. Eligibility and reward status are confirmed by the Udukku team.</p><EmptyNotice>No referral details are available yet.</EmptyNotice></section>
  </>;

  if (active === 'Community') return <>
    <PageIntro eyebrow="A ROOM FULL OF MUSIC" title="Community" description="A supportive community is part of the Udukku Music Room experience." />
    <div className="inner-grid">
      <section className="card wide-card"><div className="card-top"><div><div className="section-kicker">ANNOUNCEMENTS</div><h2>From your Music Room</h2></div><Bell size={20} className="section-icon" /></div><EmptyNotice>There are no connected announcements to show yet.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">COMMUNITY EVENTS</div><h2>Gather around music</h2><p className="body-copy">Community events are part of Habit 8-Day, Habit 12-Day and Habit 24-Day packages.</p><EmptyNotice>No upcoming events.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">YOUR PEOPLE</div><h2>Stay connected</h2><p className="body-copy">A supportive community for people who love music and want to practise consistently.</p><EmptyNotice>Community updates will appear here.</EmptyNotice></section>
    </div>
  </>;

  if (active === 'Profile') return <>
    <PageIntro eyebrow="YOUR DETAILS" title="Profile" description="Your personal and membership information will be available here after secure sign-in is connected." />
    <div className="inner-grid">
      <section className="card"><div className="section-kicker">PERSONAL DETAILS</div><h2>Your profile</h2><EmptyNotice>Your personal details will appear here.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">MUSIC & PRACTICE</div><h2>Your musical journey</h2><EmptyNotice>Instrument, style and optional practice goals can be managed once profile records are connected.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">MEMBERSHIP</div><h2>Your Music Room details</h2><EmptyNotice>Package, subscription dates, batch and facilitator require a verified membership record.</EmptyNotice></section>
      <section className="card"><div className="section-kicker">ACCOUNT & PAYMENTS</div><h2>Account settings</h2><EmptyNotice>Manage your payment details, password and notification preferences here.</EmptyNotice></section>
    </div>
  </>;

  return <>
    <section className="welcome-row">
      <div><div className="eyebrow">UDUKKU MUSIC ROOM</div><h1>The room is open.<br className="mobile-break" /> Your <em>riyaz</em> is waiting.</h1><p className="welcome-sub">You didn’t stop loving music. You just stopped having a place for it.</p></div>
      <div className="welcome-avatar"><span className="avatar"><Music2 size={19} /></span><div><span className="muted-small">MEMBER SPACE</span><strong>Your Music Room</strong></div><Sparkles className="sparkle" size={19} /></div>
    </section>
    <div className="dashboard-grid">
      <section className="card streak-card"><div className="card-top"><div><div className="section-kicker">YOUR RHYTHM</div><h2>Practice streak</h2></div><div className="streak-flame">✳</div></div><div className="empty-metric">— <span>sessions</span></div><EmptyNotice>Streak details need verified attendance records. Only scheduled practice days count; an unscheduled day is not a missed day.</EmptyNotice><button className="text-link" onClick={() => navigate('My Progress')}>Attendance details <ArrowRight size={15} /></button></section>
      <section className="card attendance-card"><div className="card-top"><div><div className="section-kicker">SHOWING UP</div><h2>Monthly attendance</h2></div><CalendarDays size={20} className="section-icon" /></div><div className="empty-stat">No attendance records yet</div><p className="card-footnote">Attendance summaries appear when scheduled sessions are connected.</p></section>
      <section className="card session-card"><div className="card-top"><div><div className="section-kicker">NEXT UP</div><h2>Your next session</h2></div></div><div className="session-placeholder"><div className="date-tile"><CalendarDays size={19} /></div><div className="session-copy"><strong>No upcoming sessions</strong><span>Your schedule will appear here once confirmed.</span></div></div><button className="join-button disabled" onClick={() => notify('There is no upcoming session to join.')}><Play size={15} /> No meeting to join</button></section>
      <section className="card time-card"><div className="card-top"><div><div className="section-kicker">TIME IN THE ROOM</div><h2>Your practice time</h2></div><div className="headphone-icon"><Headphones size={20} /></div></div><div className="empty-stat">Your practice time will appear here</div><div className="time-divider" /><div className="time-footer"><div><span>This month</span><strong>—</strong></div><div><span>Historical total</span><strong>—</strong></div></div><p className="card-footnote">Time is based on your verified session attendance.</p></section>
      <section className="card reward-card"><div className="reward-decoration"><span>✳</span><span>✳</span></div><div className="section-kicker">YOUR REWARDS</div><h2>Consistency matters.</h2><p>Your rewards details will appear here once confirmed.</p><button className="text-link" onClick={() => navigate('Rewards')}>View rewards status <ArrowRight size={15} /></button></section>
      <section className="quote-card"><div className="quote-mark">“</div><blockquote>The room is open.<br />Your riyaz is waiting.</blockquote><div className="quote-bottom"><span>UDUKKU MUSIC ROOM</span><Music2 size={18} /></div><div className="quote-wave">∿ ∿ ∿</div></section>
    </div>
  </>;
}

export default function HomePage() {
  const pathname = usePathname();
  const router = useRouter();
  const active = navItems.find(({ label }) => memberPaths[label] === pathname)?.label ?? 'Home';
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState('');
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2800); };
  const selectPage = (label: string) => { router.push(memberPaths[label] ?? '/room'); setMenuOpen(false); };
  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <main className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-mark"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={138} height={37} priority /></div>
        <div className="room-label">MUSIC ROOM <span>MEMBER SPACE</span></div>
        <nav className="side-nav" aria-label="Member navigation">
          {navItems.map(({ label, icon: Icon }) => <button key={label} onClick={() => selectPage(label)} className={`nav-link ${active === label ? 'active' : ''}`} aria-current={active === label ? 'page' : undefined}><Icon size={19} strokeWidth={1.8} /><span>{label}</span>{active === label && <span className="nav-dot" />}</button>)}
        </nav>
        <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={18} /></div><strong>Need a hand?</strong><p>We’re here to help you find your way.</p><button onClick={() => notify('Please contact the Udukku team for support.')}>Get in touch <ArrowRight size={14} /></button></div><button className="logout" onClick={() => router.push('/login')}><LogOut size={17} /> Sign in</button></div>
      </aside>

      {menuOpen && <button aria-label="Close menu" className="mobile-scrim" onClick={() => setMenuOpen(false)} />}
      <section className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="crumb">Member space <span>/</span> <b>{active}</b></div>
          <div className="top-actions"><button className="icon-button notification" aria-label="Notifications" onClick={() => notify('You have no new notifications.')}><Bell size={19} /></button><button className="user-menu" onClick={() => selectPage('Profile')}><span className="avatar small"><Users size={15} /></span><span className="user-label">My profile</span><ChevronDown size={15} /></button></div>
        </header>

        <div className="content-wrap">
          {active === 'Home' && <div className="date-line">{today}</div>}
          <ContentPage active={active} notify={notify} navigate={selectPage} />
          <footer className="page-footer"><span>Made for the music in you.</span><span>UDUKKU MUSIC ROOM <i>·</i> YOUR MUSIC ROOM</span></footer>
        </div>
      </section>
      {toast && <div className="toast" role="status">{toast} <button aria-label="Dismiss" onClick={() => setToast('')}><X size={14} /></button></div>}
    </main>
  );
}
