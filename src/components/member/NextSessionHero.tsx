'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarDays, Clock3, ExternalLink, RefreshCw } from 'lucide-react';
import { getMemberNextSession, MemberSession, QueryResult } from '@/lib/queries/member-sessions';
import { formatUmrDateTime } from '@/lib/format/dates';
import { recordMemberJoinAttempt } from '@/lib/queries/member-sessions';

type HeroData = { session: MemberSession; joinUrl: string | null } | null;
type HeroResult = QueryResult<HeroData>;

export function NextSessionHero() {
  const [result, setResult] = useState<HeroResult | null>(null);
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(Date.now());
  const load = useCallback(async () => setResult(await getMemberNextSession()), []);
  useEffect(() => { void load(); }, [load, reload]);
  useEffect(() => { const refresh=()=>{if(document.visibilityState==='visible')void load()};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)}; }, [load]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(timer); }, []);

  if (!result) return <section className="next-session-hero card" aria-live="polite"><div className="state-skeleton" /><p>Checking your next session…</p></section>;
  if (result.status === 'not_configured') return <SessionEmpty title="Session details aren’t available" text="Check back for your next session." />;
  if (result.status === 'signed_out') return <SessionEmpty title="Sign in to see what’s next" text="Your schedule is private to your member account." />;
  if (result.status === 'error') return <section className="next-session-hero card" role="alert"><h2>Session details unavailable</h2><p>{result.message}</p><button className="secondary-button" onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /> Try again</button></section>;
  if (!result.data) return <SessionEmpty title="No upcoming session is scheduled" text="When a session is scheduled for your assigned batch, it will appear here." />;

  const { session, joinUrl } = result.data;
  const start = Date.parse(session.starts_at);
  const end = Date.parse(session.ends_at);
  const terminalStatus = session.status === 'cancelled' || session.status === 'rescheduled' || session.status === 'completed';
  const canJoin = Boolean(joinUrl) && !terminalStatus;
  const reason = terminalStatus ? `This session is ${session.status}.` : !joinUrl ? 'A meeting link is not available.' : now < start ? 'The meeting link opens at the scheduled start time.' : now >= end ? 'The scheduled meeting time has ended.' : '';
  const countdown = start > now ? remainingTime(start - now) : 'Happening now';

  return <section className="next-session-hero card"><div className="next-session-heading"><div><div className="section-kicker">NEXT SESSION</div><h2>{session.title}</h2></div><span className="session-status-chip">{session.status}</span></div>
    <p className="next-session-date"><CalendarDays size={17} aria-hidden="true" />{formatUmrDateTime(session.starts_at)}</p>
    <p className="next-session-countdown"><Clock3 size={17} aria-hidden="true" />{countdown}</p>
    {canJoin && joinUrl ? <a className="join-button" href={joinUrl} target="_blank" rel="noreferrer" onClick={()=>{void recordMemberJoinAttempt(session.session_id)}}>Join scheduled meeting <ExternalLink size={15} /></a> : <div className="join-disabled" aria-disabled="true">{reason}</div>}
    <Link className="text-link" href={`/room/sessions/${session.session_id}`}>View session details <ArrowRight size={15} /></Link>
  </section>;
}

function SessionEmpty({ title, text }: { title: string; text: string }) {
  return <section className="next-session-hero card"><div className="section-kicker">NEXT SESSION</div><h2>{title}</h2><p>{text}</p><Link className="text-link" href="/room/sessions">View all sessions <ArrowRight size={15} /></Link></section>;
}

function remainingTime(milliseconds: number): string {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  if (hours >= 24) return `Starts in ${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `Starts in ${hours}h ${minutes}m`;
  return `Starts in ${Math.max(1, minutes)}m`;
}
