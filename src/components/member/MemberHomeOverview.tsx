'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, CalendarDays, CreditCard, ExternalLink, RefreshCw, Users, WalletCards } from 'lucide-react';
import { getMemberHome, type MemberHomeData, type MemberHomeResult } from '@/lib/queries/member-home';
import { getMemberCashback, type MemberCashbackResult } from '@/lib/queries/member-cashback';
import { formatUmrDateTime } from '@/lib/format/dates';
import { recordMemberJoinAttempt } from '@/lib/queries/member-sessions';

const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function MemberHomeOverview({ today }: { today: string }) {
  const [result, setResult] = useState<MemberHomeResult | null>(null);
  const [cashback, setCashback] = useState<MemberCashbackResult | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    const [member, rewardData] = await Promise.all([getMemberHome(), getMemberCashback()]);
    setResult(member);
    setCashback(rewardData);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const refresh=()=>{if(document.visibilityState==='visible')void load()};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}; }, [load]);

  if (loading || !result) return <div className="state-panel" aria-live="polite"><div className="state-skeleton"/><p>Loading your Music Room…</p></div>;
  if (result.status !== 'ready') return <div className="state-panel" role="alert"><h2>Your Music Room is unavailable</h2><p>{result.status === 'error' ? result.message : result.status === 'signed_out' ? 'Sign in to view your member dashboard.' : 'Secure sign-in is not configured.'}</p><button className="secondary-button" onClick={() => void load()}><RefreshCw size={15}/> Try again</button></div>;
  if (!result.data) return <div className="state-panel"><h2>We couldn’t find your member record</h2><p>Your account is not linked to a participant record. Please contact the Udukku team; we won’t show another member’s information.</p><Link href="/room/help" className="secondary-button">Get account help <ArrowRight size={15}/></Link></div>;

  const data: MemberHomeData = result.data;
  const next = data.sessions.filter(session => ['upcoming', 'live'].includes(session.status) && Date.parse(session.ends_at) >= Date.now()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const canJoin = Boolean(next?.meeting_url && ['upcoming','live'].includes(next.status));
  const attendanceRate = data.attendance.verified ? Math.round(data.attendance.present / data.attendance.verified * 100) : null;
  const unpaid = data.outstanding_paise;
  const latestReward = cashback?.status === 'ready' ? cashback.rows[0] : null;
  const schedule = data.batch?.recurring_days.map(day => dayNames[day]).join(' · ') || 'Schedule to be confirmed';
  return <>
    <section className="welcome-row">
      <div><div className="eyebrow">UDUKKU MUSIC ROOM · {today}</div><h1>Welcome back, {data.participant.full_name.split(' ')[0] || 'member'}.</h1><p className="welcome-sub">Your music practice, schedule and updates—all in one place.</p><p className="member-membership-line">{data.membership ? `${data.membership.package_name_snapshot} · ${data.membership.status.replaceAll('_', ' ')}` : 'Membership details are not currently available.'}</p></div>
      <div className="welcome-avatar"><span className="avatar"><Users size={19}/></span><div><span className="muted-small">MEMBER ID</span><strong>{data.participant.participant_code}</strong></div></div>
    </section>
    <div className="dashboard-grid member-home-grid">
      <section className="card streak-card"><div className="card-top"><div><div className="section-kicker">VERIFIED ATTENDANCE</div><h2>Your practice record</h2></div><Activity className="section-icon" size={20}/></div><div className="empty-metric">{data.attendance.present} <span>attended</span></div><p className="body-copy">{data.attendance.verified ? `${data.attendance.absent} verified absent · ${attendanceRate}% attendance among ${data.attendance.verified} verified records` : 'Attendance totals appear after the team verifies records.'}</p><Link className="text-link" href="/room/progress">View progress <ArrowRight size={15}/></Link></section>
      <section className="card attendance-card"><div className="card-top"><div><div className="section-kicker">THIS MONTH</div><h2>Verified participation</h2></div><CalendarDays size={20} className="section-icon"/></div><div className="empty-metric">{data.attendance.monthPresent} <span>attended</span></div><p className="body-copy">{data.attendance.monthVerified ? `From ${data.attendance.monthVerified} verified attendance records.` : 'No verified attendance recorded this month.'}</p></section>
      <section className="card session-card member-home-next"><div className="card-top"><div><div className="section-kicker">UP NEXT</div><h2>Your next session</h2></div><CalendarDays size={20} className="section-icon"/></div>{next ? <><div className="session-placeholder"><div className="date-tile"><strong>{new Date(next.starts_at).toLocaleDateString('en-IN',{day:'2-digit',month:'short',timeZone:'Asia/Kolkata'})}</strong></div><div className="session-copy"><strong>{next.title}</strong><span>{formatUmrDateTime(next.starts_at)} · {next.status}</span></div></div>{canJoin ? <a className="join-button" href={next.meeting_url!} target="_blank" rel="noopener noreferrer" onClick={()=>{void recordMemberJoinAttempt(next.session_id)}}>Join session <ExternalLink size={15}/></a> : <p className="micro-note">{next.meeting_url ? 'A meeting link is ready; joining opens at the scheduled start time.' : 'The meeting link will be available during the scheduled session if the team has added one.'}</p>}<Link href="/room/sessions" className="text-link">All sessions <ArrowRight size={15}/></Link></> : <><p className="body-copy">No upcoming sessions are currently assigned to your account.</p><Link href="/room/sessions" className="text-link">View my sessions <ArrowRight size={15}/></Link></>}</section>
      <section className="card time-card"><div className="card-top"><div><div className="section-kicker">MY BATCH</div><h2>{data.batch?.name ?? 'Batch details'}</h2></div><Users size={20} className="section-icon"/></div>{data.batch ? <><p className="body-copy">{schedule}</p><p className="body-copy">{data.batch.starts_at_local && data.batch.ends_at_local ? `${data.batch.starts_at_local.slice(0,5)}–${data.batch.ends_at_local.slice(0,5)} · ${data.batch.timezone}` : `Time to be confirmed · ${data.batch.timezone}`}</p><p className="micro-note">Facilitator: {data.batch.facilitator_name || 'Details available from the Udukku team'}</p></> : <p className="body-copy">No current batch assignment is available.</p>}<Link className="text-link" href="/room/batch">View my batch <ArrowRight size={15}/></Link></section>
      <section className="card reward-card"><div className="section-kicker">MY REWARDS</div><h2>{latestReward ? latestReward.approval_status.replaceAll('_',' ') : 'Reward status'}</h2><p>{latestReward?.approval_status === 'approved' || latestReward?.approval_status === 'paid' ? 'An approved reward is recorded in your account.' : latestReward ? 'This calculation is not confirmed money. The team will update you when its review is complete.' : 'Approved cashback or reward details will appear here when available.'}</p><Link className="text-link" href="/room/rewards">View rewards <WalletCards size={15}/></Link></section>
      <section className="card member-home-payments"><div className="section-kicker">MY PAYMENTS</div><h2>{unpaid === null ? 'Payment summary' : unpaid > 0 ? 'An invoice needs attention' : 'No outstanding balance'}</h2><p>{unpaid === null ? 'Payment information could not be loaded. Open payments to retry.' : unpaid > 0 ? `Outstanding balance: ₹${(unpaid / 100).toLocaleString('en-IN',{minimumFractionDigits:2})}` : 'Your confirmed invoice balances show no amount due.'}</p><Link className="text-link" href="/room/payments">View payments <CreditCard size={15}/></Link></section>
    </div>
    <section className="member-quick-actions" aria-label="Quick actions"><Link href="/room/sessions"><CalendarDays size={17}/> My sessions</Link><Link href="/room/batch"><Users size={17}/> My batch</Link><Link href="/room/community"><ArrowRight size={17}/> Community updates</Link><Link href="/room/payments"><CreditCard size={17}/> Payments</Link><Link href="/room/help"><ArrowRight size={17}/> Help & support</Link></section>
  </>;
}
