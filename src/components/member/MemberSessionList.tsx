'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, RefreshCw } from 'lucide-react';
import { getMemberSessions, MemberSession, QueryResult } from '@/lib/queries/member-sessions';
import { formatUmrDateTime } from '@/lib/format/dates';

export function MemberSessionList() {
  const [result, setResult] = useState<QueryResult<MemberSession[]> | null>(null);
  const [reload, setReload] = useState(0);
  const load = useCallback(async () => setResult(await getMemberSessions()), []);
  useEffect(() => { void load(); }, [load, reload]);

  if (!result) return <div className="state-panel" aria-live="polite"><div className="state-skeleton" /><p>Loading your sessions…</p></div>;
  if (result.status === 'not_configured') return <div className="state-panel"><CalendarDays aria-hidden="true" /><h3>No sessions to show</h3></div>;
  if (result.status === 'signed_out') return <div className="state-panel"><h3>Sign in to view your sessions</h3><Link href="/login">Go to member sign in</Link></div>;
  if (result.status === 'error') return <div className="state-panel" role="alert"><h3>We couldn’t load your sessions</h3><p>{result.message}</p><button className="secondary-button" onClick={() => setReload(value => value + 1)}><RefreshCw size={15} /> Try again</button></div>;
  if (!result.data.length) return <div className="state-panel"><CalendarDays aria-hidden="true" /><h3>No sessions are assigned yet</h3><p>Your schedule will appear here after a session is added to your assigned batch.</p></div>;

  return <div className="member-session-list">{result.data.map(session => <article className="member-session-row" key={session.session_id}>
    <div className="session-date-block"><strong>{formatUmrDateTime(session.starts_at, { weekday: 'short', day: 'numeric' })}</strong><span>{formatUmrDateTime(session.starts_at, { month: 'short', year: undefined })}</span></div>
    <div className="member-session-copy"><strong>{session.title}</strong><span>{formatUmrDateTime(session.starts_at)} · {formatUmrDateTime(session.ends_at, { dateStyle: undefined, timeStyle: 'short' })}</span><span className="session-status-chip">{session.status}</span></div>
    <Link className="secondary-button" href={`/room/sessions/${session.session_id}`}>Session details</Link>
  </article>)}</div>;
}
