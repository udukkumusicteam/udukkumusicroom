'use client';

import { useEffect, useState } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import { getMemberHome, type MemberHomeData } from '@/lib/queries/member-home';

export function MemberProgressPanel() {
  const [data, setData] = useState<MemberHomeData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true); setError('');
    const result = await getMemberHome();
    if (result.status === 'ready') setData(result.data);
    else setError(result.status === 'error' ? result.message : 'Sign in to view your verified progress.');
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);
  if (loading) return <div className="state-panel" aria-live="polite">Loading your verified progress…</div>;
  if (error || !data) return <div className="state-panel" role="alert"><p>{error || 'Your participant record is not linked to this account.'}</p><button className="secondary-button" onClick={() => void load()}><RefreshCw size={15}/> Retry</button></div>;
  const rate = data.attendance.verified ? Math.round(data.attendance.present / data.attendance.verified * 100) : null;
  const max = Math.max(1, ...data.attendance.monthly.map(month => month.verified));
  return <div className="member-progress-layout">
    <div className="sessions-metrics"><article><span>Verified attended</span><strong>{data.attendance.present}</strong></article><article><span>Verified absent</span><strong>{data.attendance.absent}</strong></article><article><span>Verified records</span><strong>{data.attendance.verified}</strong></article><article><span>Attendance rate among verified records</span><strong>{rate === null ? '—' : `${rate}%`}</strong></article></div>
    <section className="card"><div className="section-kicker">RECENT WEEKS</div><h2>Verified weekly participation</h2><div className="member-progress-weeks">{data.attendance.weekly.map(week=><article key={week.start}><strong>{new Date(`${week.start}T12:00:00Z`).toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'})}</strong><span>{week.present} attended · {week.absent} absent</span><small>{week.verified ? `${week.verified} verified records` : 'No verified records'}</small></article>)}</div><p className="micro-note">No records in a week do not imply an absence.</p></section>
    <section className="card member-progress-chart"><div className="card-top"><div><div className="section-kicker">VERIFIED HISTORY</div><h2>Monthly attendance</h2></div><Activity size={20} className="section-icon"/></div>{data.attendance.monthly.length ? <><div className="member-progress-bars" role="img" aria-label="Monthly verified attendance counts. Bars show attended and absent records separately.">{data.attendance.monthly.map(row => <div className="member-progress-month" key={row.month}><div className="member-progress-bar" title={`${row.present} attended, ${row.absent} absent`}><i style={{ height: `${Math.max(0, row.present / max * 100)}%` }}/><b style={{ height: `${Math.max(0, row.absent / max * 100)}%` }}/></div><strong>{new Date(`${row.month}-01T12:00:00Z`).toLocaleDateString('en-IN',{month:'short',year:'2-digit',timeZone:'UTC'})}</strong><small>{row.verified} verified</small></div>)}</div><p className="micro-note"><span className="member-progress-legend present"/> Attended <span className="member-progress-legend absent"/> Absent. Unverified or missing records are not counted.</p></> : <p className="body-copy">No verified attendance records are available yet. Pending or unreviewed records are not represented as attended or missed.</p>}</section>
    <section className="card"><div className="section-kicker">HOW THIS IS CALCULATED</div><h2>Only reviewed records count</h2><p className="body-copy">Attendance totals use records the team marked verified. This page does not infer practice time from meeting connection duration, camera activity, or unscheduled days.</p></section>
  </div>;
}
