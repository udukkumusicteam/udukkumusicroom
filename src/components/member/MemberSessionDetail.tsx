'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Clock3, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { AttendanceInterval, getMemberSessionDetail } from '@/lib/queries/member-sessions';
import { formatUmrDateTime } from '@/lib/format/dates';
import { recordMemberJoinAttempt } from '@/lib/queries/member-sessions';

export function MemberSessionDetail({ sessionId }: { sessionId: string }) {
  const [result, setResult] = useState<Awaited<ReturnType<typeof getMemberSessionDetail>> | null>(null);
  const [reload, setReload] = useState(0);
  const [copyStatus, setCopyStatus] = useState('');
  const load = useCallback(async () => setResult(await getMemberSessionDetail(sessionId)), [sessionId]);
  useEffect(() => { void load(); }, [load, reload]);
  useEffect(() => { const refresh=()=>{if(document.visibilityState==='visible')void load()};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}; }, [load]);

  if (!result) return <div className="state-panel" aria-live="polite"><div className="state-skeleton" /><p>Loading session details…</p></div>;
  if (result.status === 'not_configured') return <StateMessage title="Session details are unavailable" message="No session details are available." />;
  if (result.status === 'signed_out') return <StateMessage title="Sign in to view session evidence" message="Session records are private to your account." />;
  if (result.status === 'error') return <div className="state-panel" role="alert"><h3>We couldn’t load session details</h3><p>{result.message}</p><button className="secondary-button" onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /> Try again</button></div>;
  if (!result.data) return <StateMessage title="This session isn’t available" message="It may not be assigned to your account, or the link may no longer be valid." />;

  const { session, attendance, intervals, meetingUrl } = result.data;
  const eligibleToJoin = Boolean(meetingUrl && ['upcoming','live'].includes(session.status));
  async function copyMeetingLink() {
    if (!meetingUrl) return;
    try { await navigator.clipboard.writeText(meetingUrl); setCopyStatus('Meeting link copied.'); }
    catch { setCopyStatus('Copy is unavailable in this browser. Select the link text to copy it.'); }
  }
  const attendanceLabel = !attendance ? 'Not recorded' : attendance.verification_status !== 'verified' ? (attendance.verification_status === 'needs_review' ? 'Under review' : 'Awaiting verification') : attendance.status.replaceAll('_',' ');
  return <div className="session-detail-stack">
    <Link className="back-link" href="/room/sessions"><ArrowLeft size={16} /> All sessions</Link>
    <section className="card session-detail-card"><div className="section-kicker">SESSION DETAILS</div><h2>{session.title}</h2><p>{formatUmrDateTime(session.starts_at)} – {formatUmrDateTime(session.ends_at, { dateStyle: undefined, timeStyle: 'short' })}</p>
      {meetingUrl&&eligibleToJoin&&<div className="member-meeting-access"><div className="member-meeting-link-row"><span>Meeting link</span><code>{meetingUrl}</code><button className="sessions-secondary" type="button" onClick={()=>void copyMeetingLink()}><Copy size={14}/>{copyStatus==='Meeting link copied.'?<><Check size={14}/>Copied</>:'Copy link'}</button></div><a className="sessions-primary" href={meetingUrl} target="_blank" rel="noopener noreferrer" onClick={()=>{void recordMemberJoinAttempt(session.session_id)}}>Join now <ExternalLink size={14}/></a>{copyStatus&&<p className="micro-note" role="status">{copyStatus}</p>}</div>}
      {!meetingUrl&&['upcoming','live'].includes(session.status)&&<p className="micro-note">The team has not added a meeting link for this session yet.</p>}
      <div className="verdict-summary"><span>Attendance status</span><strong>{attendanceLabel}</strong></div>
      {session.status === 'cancelled' || session.status === 'rescheduled' ? <p className="body-copy">Session status: {session.status}. {session.cancellation_or_change_reason || 'No reason has been recorded.'}</p> : null}
      {!attendance && <p className="body-copy">No attendance verdict is available for this session yet.</p>}
    </section>
    <section className="card"><div className="section-kicker">ATTENDANCE EVIDENCE</div><h2>Meeting intervals</h2>
      {intervals.length ? <ul className="interval-list">{intervals.map((interval: AttendanceInterval) => <li key={interval.interval_id}><Clock3 size={16} aria-hidden="true" /><span>{formatUmrDateTime(interval.joined_at)} – {interval.left_at ? formatUmrDateTime(interval.left_at, { dateStyle: undefined, timeStyle: 'short' }) : 'No leave time recorded'}</span><small>{interval.source.replaceAll('_', ' ')} · {interval.verified ? 'verified source' : 'unverified source'}</small></li>)}</ul> : <p className="body-copy">No meeting intervals are available for this session.</p>}
      <p className="micro-note">Intervals show source evidence. A link click alone is not proof of attendance.</p>
    </section>
  </div>;
}

function StateMessage({ title, message }: { title: string; message: string }) {
  return <div className="state-panel"><h3>{title}</h3><p>{message}</p><Link className="secondary-button" href="/login">Member sign in</Link></div>;
}
