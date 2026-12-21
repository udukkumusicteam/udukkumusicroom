'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { getMemberSessions, MemberSession, QueryResult } from '@/lib/queries/member-sessions';
import { formatUmrDateTime } from '@/lib/format/dates';

const indiaDateKey=(value:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(value);
const shiftDateKey=(key:string,days:number)=>{const d=new Date(`${key}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
const weekStartToday=()=>{const today=indiaDateKey(new Date()),d=new Date(`${today}T00:00:00Z`);return shiftDateKey(today,-d.getUTCDay())};
const formatDay=(key:string)=>new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const canJoin=(session:MemberSession)=>Boolean(session.meeting_url&&['upcoming','live'].includes(session.status)&&Date.now()>=Date.parse(session.starts_at)&&Date.now()<Date.parse(session.ends_at));
const meetingReadyNotice=(session:MemberSession)=>Boolean(session.meeting_url&&['upcoming','live'].includes(session.status)&&Date.now()<Date.parse(session.starts_at));

export function MemberSessionList() {
  const [result, setResult] = useState<QueryResult<MemberSession[]> | null>(null);
  const [reload, setReload] = useState(0);
  const [view,setView]=useState<'week'|'all'>('week');
  const [weekStart,setWeekStart]=useState(weekStartToday);
  const load = useCallback(async () => setResult(await getMemberSessions()), []);
  useEffect(() => { void load(); }, [load, reload]);
  useEffect(() => { const refresh=()=>{if(document.visibilityState==='visible')void load()};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}; }, [load]);

  const sessions=useMemo(()=>result?.status==='ready'?result.data:[],[result]);
  const weekDays=useMemo(()=>Array.from({length:7},(_,i)=>shiftDateKey(weekStart,i)),[weekStart]);
  const weekGroups=useMemo(()=>weekDays.map(date=>({date,items:sessions.filter(s=>indiaDateKey(new Date(s.starts_at))===date)})),[weekDays,sessions]);

  if (!result) return <div className="state-panel" aria-live="polite"><div className="state-skeleton" /><p>Loading your sessions…</p></div>;
  if (result.status === 'not_configured') return <div className="state-panel"><CalendarDays aria-hidden="true" /><h3>No sessions to show</h3></div>;
  if (result.status === 'signed_out') return <div className="state-panel"><h3>Sign in to view your sessions</h3><Link href="/login">Go to member sign in</Link></div>;
  if (result.status === 'error') return <div className="state-panel" role="alert"><h3>We couldn’t load your sessions</h3><p>{result.message}</p><button className="secondary-button" onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /> Try again</button></div>;
  if (!result.data.length) return <div className="state-panel"><CalendarDays aria-hidden="true" /><h3>No sessions are assigned yet</h3><p>Your schedule will appear here after a session is added to your assigned batch.</p></div>;

  return <div className="member-session-agenda">
    <header className="member-session-agenda-head"><div><span className="section-kicker">YOUR INDIVIDUAL MEETINGS</span><h2>{view==='week'?`${formatDay(weekStart)} – ${formatDay(shiftDateKey(weekStart,6))}`:'All scheduled sessions'}</h2></div><div><button className="sessions-secondary" onClick={()=>void load()}><RefreshCw size={14}/> Refresh</button><button className={view==='week'?'selected':''} onClick={()=>setView('week')}>Week</button><button className={view==='all'?'selected':''} onClick={()=>setView('all')}>All</button></div></header>
    {view==='week'&&<nav className="member-session-week-nav"><button aria-label="Previous week" onClick={()=>setWeekStart(key=>shiftDateKey(key,-7))}><ChevronLeft size={16}/> Previous week</button><button onClick={()=>setWeekStart(weekStartToday())}>This week</button><button aria-label="Next week" onClick={()=>setWeekStart(key=>shiftDateKey(key,7))}>Next week <ChevronRight size={16}/></button></nav>}
    {view==='week'?<div className="member-session-week">{weekGroups.map(({date,items})=><section className={items.length?'has-member-sessions':''} key={date}><h3>{formatDay(date)}</h3>{items.length?items.map(session=><article className="member-session-row" key={session.session_id}><div className="session-date-block"><strong>{formatUmrDateTime(session.starts_at,{timeStyle:'short'})}</strong><span>{formatUmrDateTime(session.ends_at,{dateStyle:undefined,timeStyle:'short'})}</span></div><div className="member-session-copy"><strong>{session.title}</strong><span className="session-status-chip">{session.status}</span></div><div className="member-session-actions">{canJoin(session)&&<a className="sessions-secondary" href={session.meeting_url!} target="_blank" rel="noopener noreferrer">Join meeting</a>}{meetingReadyNotice(session)&&<small className="micro-note">Meeting link is ready; joining opens at session time.</small>}<Link className="secondary-button" href={`/room/sessions/${session.session_id}`}>Session details</Link></div></article>):<p>No session scheduled</p>}</section>)}</div>:<div className="member-session-list">{result.data.map(session=><article className="member-session-row" key={session.session_id}>
      <div className="session-date-block"><strong>{formatUmrDateTime(session.starts_at, { weekday: 'short', day: 'numeric' })}</strong><span>{formatUmrDateTime(session.starts_at, { month: 'short', year: undefined })}</span></div>
      <div className="member-session-copy"><strong>{session.title}</strong><span>{formatUmrDateTime(session.starts_at)} · {formatUmrDateTime(session.ends_at, { dateStyle: undefined, timeStyle: 'short' })}</span><span className="session-status-chip">{session.status}</span></div>
      <div className="member-session-actions">{canJoin(session)&&<a className="sessions-secondary" href={session.meeting_url!} target="_blank" rel="noopener noreferrer">Join meeting</a>}{meetingReadyNotice(session)&&<small className="micro-note">Meeting link is ready; joining opens at session time.</small>}<Link className="secondary-button" href={`/room/sessions/${session.session_id}`}>Session details</Link></div>
    </article>)}</div>}
  </div>;
}
