'use client';

import { useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Activity, ArrowDownToLine, ArrowRight, Bell, CalendarDays, ChevronDown,
  CircleHelp, CreditCard, Download, LayoutDashboard, Menu, Megaphone, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Users, WalletCards, X,
} from 'lucide-react';

type Item = { label: string; icon: typeof LayoutDashboard };
const items: Item[] = [
  { label: 'Overview', icon: LayoutDashboard }, { label: 'Participants', icon: Users },
  { label: 'Attendance', icon: Activity }, { label: 'Batches', icon: Users },
  { label: 'Sessions', icon: CalendarDays }, { label: 'Cashback', icon: WalletCards },
  { label: 'Payments', icon: CreditCard }, { label: 'Community', icon: Megaphone },
  { label: 'Analytics', icon: ArrowDownToLine }, { label: 'Settings', icon: Settings },
];
const managementPaths: Record<string, string> = {
  Overview: '/manage', Participants: '/manage/participants', Attendance: '/manage/attendance',
  Batches: '/manage/batches', Sessions: '/manage/sessions', Cashback: '/manage/cashback',
  Payments: '/manage/payments', Community: '/manage/community', Analytics: '/manage/analytics', Settings: '/manage/settings',
};
const moduleContent: Record<string, { eyebrow: string; title: string; detail: string; action?: string }> = {
  Participants: { eyebrow: 'MEMBERSHIP', title: 'Participants', detail: 'Participant records will appear here when they are added.', action: 'Add participant' },
  Attendance: { eyebrow: 'PRACTICE RECORDS', title: 'Attendance', detail: 'Scheduled sessions and attendance records will appear here.', action: 'Review attendance' },
  Batches: { eyebrow: 'PRACTICE GROUPS', title: 'Batches', detail: 'Create a batch to organise participants, facilitators and recurring sessions.', action: 'Create batch' },
  Sessions: { eyebrow: 'SCHEDULING', title: 'Sessions', detail: 'Scheduled practice sessions will appear here.', action: 'Schedule session' },
  Cashback: { eyebrow: 'REWARDS & PAYOUTS', title: 'Cashback', detail: 'Package-specific attendance bands follow the UMR brochure. Calculations require verified monthly attendance.' },
  Payments: { eyebrow: 'FINANCE', title: 'Payments', detail: 'Payment records will appear here when recorded.', action: 'Record payment' },
  Community: { eyebrow: 'COMMUNITY', title: 'Community', detail: 'Announcements and community events will appear here.', action: 'Create announcement' },
  Analytics: { eyebrow: 'REPORTING', title: 'Analytics', detail: 'Reports will be available as verified participant, session and attendance records are added.', action: 'Export report' },
  Settings: { eyebrow: 'PORTAL CONFIGURATION', title: 'Settings', detail: 'Manage access, notifications and connected services for Udukku Music Room.', action: 'Manage settings' },
};

export default function ManagePage() {
  const pathname = usePathname();
  const router = useRouter();
  const active = items.find(({ label }) => managementPaths[label] === pathname)?.label ?? 'Overview';
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const showNotice = (message: string) => { setNotice(message); window.setTimeout(() => setNotice(''), 3200); };
  const select = (label: string) => { router.push(managementPaths[label] ?? '/manage'); setOpen(false); setSearch(''); };
  const content = moduleContent[active];
  const searchPlaceholder = active === 'Participants' ? 'Search participants' : active === 'Sessions' ? 'Find a session' : `Search ${active.toLowerCase()}`;

  return <main className="manage-shell">
    <aside className={`manage-sidebar ${open ? 'manage-sidebar-open' : ''}`}>
      <div className="manage-brand"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={138} height={37} priority /></div>
      <div className="manage-label">MUSIC ROOM <span>TEAM PORTAL</span></div>
      <nav className="manage-nav" aria-label="Management navigation">{items.map(({ label, icon: Icon }) => <button key={label} className={active === label ? 'current' : ''} onClick={() => select(label)} aria-current={active === label ? 'page' : undefined}><Icon size={17} /><span>{label}</span>{active === label && <i />}</button>)}</nav>
      <div className="manage-side-footer"><div className="manage-help"><CircleHelp size={18} /><div><strong>Need support?</strong><span>Contact your Udukku administrator.</span></div></div><button className="manage-signout" onClick={() => router.push('/login')}>Sign out <ArrowRight size={14} /></button></div>
    </aside>
    {open && <button className="manage-scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}
    <section className="manage-main">
      <header className="manage-topbar"><button className="manage-menu" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={21} /></button><div className="manage-crumb">Team portal <span>/</span> <b>{active}</b></div><div className="manage-top-actions"><button aria-label="Notifications" onClick={() => showNotice('You have no new notifications.')}><Bell size={18} /></button><button className="manage-user" onClick={() => select('Settings')}><span className="staff-avatar"><ShieldCheck size={16} /></span><span>Udukku team</span><ChevronDown size={14} /></button></div></header>
      <div className="manage-content">
        <div className="manage-page-heading"><div><div className="section-kicker">{content?.eyebrow ?? 'YOUR MUSIC ROOM'}</div><h1>{content?.title ?? 'Overview'}</h1><p>{content?.detail ?? 'A clear view of your Music Room operations.'}</p></div>{content?.action && <button className="manage-primary" onClick={() => active === 'Analytics' ? showNotice('There are no records to export yet.') : setDialog(active)}><Plus size={16} />{content.action}</button>}</div>
        {active === 'Overview' ? <>
          <div className="manage-intro-card"><div className="intro-art"><div className="intro-ornament">♫</div></div><div className="intro-copy"><span className="section-kicker">UDUKKU MUSIC ROOM</span><h2>Consistency should be recognised.<br />Accountability should be created.</h2><p>Your operations overview will take shape as participant, batch and session records are added.</p><button onClick={() => select('Participants')}>Go to participants <ArrowRight size={15} /></button></div></div>
          <div className="manage-section-title"><div><span className="section-kicker">TODAY & NEXT</span><h2>Session schedule</h2></div><button className="manage-outline" onClick={() => select('Sessions')}>View sessions <ArrowRight size={14} /></button></div>
          <div className="manage-empty-card"><div className="manage-empty-icon"><CalendarDays size={21} /></div><div><strong>No sessions to display</strong><p>Sessions will appear here once scheduled.</p></div><button onClick={() => setDialog('Sessions')}>Schedule a session <Plus size={14} /></button></div>
          <div className="manage-shortcuts"><button onClick={() => select('Attendance')}><Activity size={19} /><span><strong>Attendance review</strong><small>Review session attendance records</small></span><ArrowRight size={15} /></button><button onClick={() => select('Cashback')}><WalletCards size={19} /><span><strong>Cashback review</strong><small>Review policy and payout status</small></span><ArrowRight size={15} /></button><button onClick={() => select('Community')}><Megaphone size={19} /><span><strong>Community updates</strong><small>Publish announcements and events</small></span><ArrowRight size={15} /></button></div>
        </> : <>
          <div className="manage-toolbar"><label className="manage-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} /></label><button className="manage-filter" onClick={() => showNotice('Filters will be available when records are added.')}>Filters <ChevronDown size={14} /></button><button className="manage-outline" onClick={() => showNotice('There are no records to export yet.')}><Download size={15} /> Export</button><button className="dots-button" aria-label="More actions" onClick={() => setDialog(active)}><MoreHorizontal size={19} /></button></div>
          <section className="manage-record-panel"><div className="record-panel-head"><div><span className="section-kicker">{active.toUpperCase()}</span><h2>{active === 'Cashback' ? 'Policy and payout activity' : active === 'Community' ? 'Announcements and events' : active === 'Settings' ? 'Portal configuration' : `${active} records`}</h2></div><span className="record-count">No records</span></div><div className="record-empty"><div className="record-empty-symbol">{active === 'Cashback' ? <WalletCards size={24} /> : active === 'Community' ? <Megaphone size={24} /> : active === 'Settings' ? <Settings size={24} /> : <Users size={24} />}</div><h3>{search ? 'No matching records' : active === 'Cashback' ? 'No cashback calculations to review' : `No ${active.toLowerCase()} to show`}</h3><p>{search ? 'Try another search.' : content?.detail}</p>{active === 'Cashback' && <p className="record-note">Habit 24-Day attendance of 13 sessions is not assigned a refund tier in the brochure and must be reviewed manually.</p>}{active === 'Attendance' && <p className="record-note">Facilitator attendance checks remain part of the review process.</p>}{active !== 'Analytics' && active !== 'Cashback' && <button className="manage-primary" onClick={() => setDialog(active)}><Plus size={15} />{content?.action ?? 'Add record'}</button>}</div></section>
          {active === 'Cashback' && <section className="manage-cashback-rules"><div className="section-kicker">BROCHURE ATTENDANCE BANDS</div><h2>Current package tiers</h2><div className="manage-rule-grid"><p><strong>Habit 8-Day</strong><span>0–4: 0% · 5–6: 50% · 7–8: 90%</span></p><p><strong>Habit 12-Day</strong><span>0–6: 0% · 7–10: 50% · 11–12: 90%</span></p><p><strong>Habit 24-Day</strong><span>0–12: 0% · 13: review · 14–20: 50% · 21–24: 90%</span></p></div><p className="record-note">A valid session uses facilitator-recorded attendance and verified video-on evidence of at least 40 minutes. The 13-session Habit 24-Day gap is reviewed manually.</p></section>}
          <div className="manage-footer-note"><ShieldCheck size={14} /> Access and changes are subject to team permissions.</div>
        </>}
      </div>
    </section>
    {dialog && <div className="dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDialog(''); }}><section className="manage-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div className="dialog-head"><div><span className="section-kicker">{dialog.toUpperCase()}</span><h2 id="dialog-title">{dialog === 'Sessions' ? 'Schedule a session' : dialog === 'Participants' ? 'Add a participant' : dialog === 'Batches' ? 'Create a batch' : dialog === 'Community' ? 'Create an announcement' : dialog === 'Payments' ? 'Record a payment' : 'Add details'}</h2></div><button className="dialog-close" aria-label="Close" onClick={() => setDialog('')}><X size={19} /></button></div><p>Complete setup and connect your Music Room records to continue.</p><div className="dialog-info">This form is ready for your workflow. Saving requires a secure connection to the Udukku portal.</div><div className="dialog-actions"><button className="manage-outline" onClick={() => setDialog('')}>Cancel</button><button className="manage-primary" onClick={() => { setDialog(''); showNotice('Changes cannot be saved until the portal is connected.'); }}>Continue</button></div></section></div>}
    {notice && <div className="manage-toast" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></div>}
  </main>;
}
