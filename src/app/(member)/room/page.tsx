'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import { MemberSessionDetail } from '@/components/member/MemberSessionDetail';
import { MemberSessionList } from '@/components/member/MemberSessionList';
import { MemberCashbackPanel } from '@/components/member/MemberCashbackPanel';
import { MyBatchPanel } from '@/components/member/MyBatchPanel';
import { MemberPaymentsPanel } from '@/components/member/MemberPaymentsPanel';
import { MemberCommunityFeed } from '@/components/member/CommunityFeed';
import { getMyCommunityUnreadCount } from '@/app/(manage)/manage/community/actions';
import { MemberPasswordSettings } from '@/components/member/MemberPasswordSettings';
import { MemberHomeOverview } from '@/components/member/MemberHomeOverview';
import { MemberActivityCalendar } from '@/components/member/MemberActivityCalendar';
import { MemberProfilePanel } from '@/components/member/MemberProfilePanel';
import { MemberProgressPanel } from '@/components/member/MemberProgressPanel';
import { MemberNotificationMenu } from '@/components/member/MemberNotificationMenu';
import { MemberSupportPanel } from '@/components/member/MemberSupportPanel';
import { signOutFromPortal } from '@/lib/queries/auth';
import { formatUmrDate } from '@/lib/format/dates';
import {
  Activity, ArrowRight, CalendarDays, ChevronDown, CircleHelp,
  Home, LogOut, Menu, Settings2,
  Users, WalletCards, CreditCard,
} from 'lucide-react';

type NavItem = { label: string; icon: typeof Home };
const navItems: NavItem[] = [
  { label: 'Home', icon: Home }, { label: 'My Batch', icon: Users },
  { label: 'My Sessions', icon: CalendarDays }, { label: 'My Progress', icon: Activity },
  { label: 'Community', icon: Users }, { label: 'My Rewards', icon: WalletCards },
  { label: 'My Payments', icon: CreditCard }, { label: 'My Profile', icon: Settings2 },
  { label: 'Help & Support', icon: CircleHelp },
];
const memberPaths: Record<string, string> = {
  Home: '/room', 'My Batch': '/room/batch', 'My Sessions': '/room/sessions', 'My Progress': '/room/progress',
  Community: '/room/community', 'My Rewards': '/room/rewards', 'My Payments': '/room/payments', 'My Profile': '/room/profile', 'Help & Support': '/room/help',
};

function PageIntro({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="page-intro"><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>;
}

function ContentPage({ active, navigate, onUnread }: { active: string; navigate: (page: string) => void; onUnread:(count:number)=>void }) {
  if (active === 'My Progress') return <>
    <PageIntro eyebrow="YOUR MUSICAL JOURNEY" title="My progress" description="A gentle summary of verified participation, with no invented practice scores." />
    <MemberProgressPanel />
  </>;

  if (active === 'My Sessions') return <>
    <PageIntro eyebrow="YOUR PRACTICE SPACE" title="My sessions" description="Your assigned schedule, session details, and available attendance evidence." />
    <MemberSessionList />
  </>;

  if (active === 'My Batch') return <>
    <PageIntro eyebrow="YOUR MUSIC ROOM SCHEDULE" title="My Batch" description="Here’s where your practice journey happens." />
    <MyBatchPanel />
  </>;

  if (active === 'My Payments') return <>
    <PageIntro eyebrow="MEMBERSHIP & PAYMENTS" title="Payments" description="Your membership invoices, confirmed payments and receipts." />
    <MemberPaymentsPanel />
  </>;

  if (active === 'My Rewards') return <>
    <PageIntro eyebrow="YOUR CASHBACK RECORD" title="Rewards" description="See your own provisional calculation, review status and confirmed payouts." />
    <MemberCashbackPanel />
  </>;

  if (active === 'Community') return <>
    <PageIntro eyebrow="A ROOM FULL OF MUSIC" title="Community" description="Official announcements and private updates selected for you." />
    <MemberCommunityFeed onUnread={onUnread}/>
  </>;

  if (active === 'Help & Support') return <>
    <PageIntro eyebrow="WE’RE HERE FOR YOU" title="Help & Support" description="Find the right next step for membership, schedule, sessions, payments or account access." />
    <div className="inner-grid">
      <section className="card"><div className="section-kicker">BATCH & SCHEDULE</div><h2>Need a different schedule?</h2><p className="body-copy">Submit a batch change request. The team reviews it; your current assignment stays unchanged until approved.</p><button className="secondary-button" onClick={() => navigate('My Batch')}>Open My Batch <ArrowRight size={15}/></button></section>
      <section className="card"><div className="section-kicker">PAYMENTS</div><h2>Invoice or payment question?</h2><p className="body-copy">View invoices, submit proof where available, or send a query through the payment workflow.</p><button className="secondary-button" onClick={() => navigate('My Payments')}>Open My Payments <ArrowRight size={15}/></button></section>
      <section className="card"><div className="section-kicker">SESSIONS</div><h2>Need help joining?</h2><p className="body-copy">Check your session schedule and any meeting link provided by the team.</p><button className="secondary-button" onClick={() => navigate('My Sessions')}>Open My Sessions <ArrowRight size={15}/></button></section>
      <section className="card"><div className="section-kicker">COMMUNITY</div><h2>Ask about an update</h2><p className="body-copy">Open the update and use private replies when the message allows them.</p><button className="secondary-button" onClick={() => navigate('Community')}>Open Community <ArrowRight size={15}/></button></section>
    </div>
    <section className="card section-card"><div className="section-kicker">QUICK ANSWERS</div><h2>Frequently asked questions</h2><div className="member-faq"><details><summary>When will my attendance update?</summary><p>Attendance appears in your progress after the team verifies the record. Pending records are not counted as attended or missed.</p></details><details><summary>Can I change my batch myself?</summary><p>No. Submit a request from My Batch. Your current assignment stays in place until an authorised team member reviews and approves a transfer.</p></details><details><summary>Can I pay through this portal?</summary><p>No payment gateway is connected here. You can view invoices and submit payment proof where available; a payment is not counted as received until Finance confirms it.</p></details><details><summary>Where is my session meeting link?</summary><p>A link appears only when the team has added it to your assigned session. Join controls are available during the scheduled session window.</p></details></div></section>
    <MemberSupportPanel />
  </>;

  if (active === 'My Profile') return <>
    <PageIntro eyebrow="YOUR DETAILS" title="Profile" description="Your personal and membership information." />
    <MemberProfilePanel />
    <section className="card section-card"><div className="section-kicker">ACCOUNT SECURITY</div><h2>Change your password</h2><p className="body-copy">Choose a new password for this member account.</p><MemberPasswordSettings /></section>
  </>;

  return <>
    <MemberHomeOverview today={new Intl.DateTimeFormat('en-IN',{dateStyle:'full',timeZone:'Asia/Kolkata'}).format(new Date())}/>
    <MemberActivityCalendar />
    <section className="card section-card"><div className="section-kicker">LATEST UPDATES</div><MemberCommunityFeed latestOnly onUnread={onUnread}/></section>
  </>;
}

export default function HomePage() {
  const pathname = usePathname();
  const router = useRouter();
  const sessionDetailId = pathname.match(/^\/room\/sessions\/([^/]+)\/?$/)?.[1] ?? null;
  const active = navItems.find(({ label }) => memberPaths[label] === pathname)?.label ?? (sessionDetailId ? 'My Sessions' : 'Home');
  const [menuOpen, setMenuOpen] = useState(false);
  const [today, setToday] = useState('');
  const [communityUnread,setCommunityUnread]=useState(0);
  useEffect(() => { setToday(formatUmrDate(new Date())); void getMyCommunityUnreadCount().then(setCommunityUnread); }, []);
  const selectPage = (label: string) => { router.push(memberPaths[label] ?? '/room'); setMenuOpen(false); };
  const signOut = async () => { await signOutFromPortal(); router.push('/login'); };

  return (
    <main className="app-shell">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-mark"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={138} height={37} priority /></div>
        <div className="room-label">MUSIC ROOM <span>MEMBER SPACE</span></div>
        <nav className="side-nav" aria-label="Member navigation">
          {navItems.map(({ label, icon: Icon }) => <button key={label} onClick={() => selectPage(label)} className={`nav-link ${active === label ? 'active' : ''}`} aria-current={active === label ? 'page' : undefined}><Icon size={19} strokeWidth={1.8} /><span>{label}</span>{label==='Community'&&communityUnread>0&&<b className="community-nav-count" aria-label={`${communityUnread} unread community messages`}>{communityUnread>99?'99+':communityUnread}</b>}{active === label && <span className="nav-dot" />}</button>)}
        </nav>
        <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={18} /></div><strong>Need a hand?</strong><p>We’re here to help you find your way.</p><button onClick={() => selectPage('Help & Support')}>Get in touch <ArrowRight size={14} /></button></div><button className="logout" onClick={() => { void signOut(); }}><LogOut size={17} /> Sign out</button></div>
      </aside>

      {menuOpen && <button aria-label="Close menu" className="mobile-scrim" onClick={() => setMenuOpen(false)} />}
      <section className="main-area">
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="crumb">Member space <span>/</span> <b>{active}</b></div>
          <div className="top-actions"><MemberNotificationMenu/><button className="user-menu" onClick={() => selectPage('My Profile')}><span className="avatar small"><Users size={15} /></span><span className="user-label">My profile</span><ChevronDown size={15} /></button></div>
        </header>

        <div className="content-wrap">
          {active === 'Home' && <div className="date-line">{today}</div>}
          {sessionDetailId ? <MemberSessionDetail sessionId={sessionDetailId} /> : <ContentPage active={active} navigate={selectPage} onUnread={setCommunityUnread} />}
          <footer className="page-footer"><span>Made for the music in you.</span><span>UDUKKU MUSIC ROOM <i>·</i> YOUR MUSIC ROOM</span></footer>
        </div>
      </section>
    </main>
  );
}
