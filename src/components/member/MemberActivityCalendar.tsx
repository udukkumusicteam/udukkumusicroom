'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, CreditCard, Music2, RefreshCw, Bell, PartyPopper } from 'lucide-react';
import { getMemberSessions } from '@/lib/queries/member-sessions';
import { getMyPayments } from '@/lib/queries/member-payments';
import { getMyCommunityMessages } from '@/app/(manage)/manage/community/actions';
import { getMemberNotifications } from '@/app/(member)/room/notifications/actions';
import { umrDateKey } from '@/lib/format/dates';

type ActivityKind = 'session' | 'event' | 'payment' | 'reminder';
type Activity = { id: string; kind: ActivityKind; date: string; time: string | null; title: string; detail: string; href: string | null };
const timeOf = (value: string | null) => value ? new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }).format(new Date(value)) : null;
const dateOf = (value: string) => umrDateKey(new Date(value));
const monthKey = (value: Date) => `${value.getUTCFullYear()}-${String(value.getUTCMonth() + 1).padStart(2, '0')}`;
const moveMonth = (key: string, step: number) => { const date = new Date(`${key}-01T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + step); return monthKey(date); };
const shortDate = (key: string) => new Date(`${key}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export function MemberActivityCalendar() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [month, setMonth] = useState(() => monthKey(new Date(`${umrDateKey()}T12:00:00Z`)));
  const [selectedDate, setSelectedDate] = useState(() => umrDateKey());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [sessions, payments, community, notifications] = await Promise.all([
      getMemberSessions(), getMyPayments(), getMyCommunityMessages(), getMemberNotifications(),
    ]);
    const issues = [sessions.status === 'error' ? sessions.message : null, payments.error,
      community.ok ? null : community.message, notifications.ok ? null : notifications.message].filter(Boolean);
    if (issues.length) {
      setError('Some calendar activities could not be loaded. Refresh to try again.');
    } else {
      const items: Activity[] = [];
      if (sessions.status === 'ready') for (const session of sessions.data) {
        items.push({ id: `session-${session.session_id}`, kind: 'session', date: dateOf(session.starts_at), time: timeOf(session.starts_at), title: session.title, detail: `Session · ${session.status.replaceAll('_', ' ')}`, href: `/room/sessions/${session.session_id}` });
      }
      if (payments.data) {
        for (const invoice of payments.data.invoices) {
          if (invoice.due_date && invoice.amount_due_paise > 0 && !['draft', 'cancelled', 'paid', 'refunded'].includes(invoice.status)) {
            items.push({ id: `due-${invoice.invoice_id}`, kind: 'reminder', date: invoice.due_date, time: null, title: 'Payment due', detail: `${invoice.invoice_number} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(invoice.amount_due_paise / 100)} remaining`, href: '/room/payments' });
          }
        }
        for (const payment of payments.data.payments) if (payment.status === 'confirmed' && payment.paid_at) {
          items.push({ id: `payment-${payment.payment_id}`, kind: 'payment', date: dateOf(payment.paid_at), time: timeOf(payment.paid_at), title: 'Payment received', detail: `${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(payment.amount_paise / 100)} · ${payment.payment_method ?? 'Payment'}`, href: '/room/payments' });
        }
      }
      if (community.ok) for (const event of community.data.events) {
        items.push({ id: `event-${event.event_id}`, kind: 'event', date: dateOf(event.starts_at), time: timeOf(event.starts_at), title: event.title, detail: event.description || 'Udukku Music Room event', href: event.registration_url });
      }
      if (notifications.ok) for (const notice of notifications.data.notifications) {
        const relevant = ['payment', 'event', 'session'].includes(notice.category) && /remind|reminder/i.test(`${notice.title} ${notice.body}`);
        if (relevant) items.push({ id: `notice-${notice.notification_id}`, kind: 'reminder', date: dateOf(notice.created_at), time: timeOf(notice.created_at), title: notice.title, detail: notice.body, href: notice.category === 'payment' ? '/room/payments' : notice.category === 'session' ? '/room/sessions' : '/room/community' });
      }
      const unique = new Map(items.map(item => [item.id, item]));
      setActivities([...unique.values()].sort((a, b) => `${a.date} ${a.time ?? ''}`.localeCompare(`${b.date} ${b.time ?? ''}`)));
      setError('');
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); const refresh = () => { if (document.visibilityState === 'visible') void load(); }; window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh); return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); }; }, [load]);

  const days = useMemo(() => {
    const first = new Date(`${month}-01T12:00:00Z`);
    const gridStart = new Date(first); gridStart.setUTCDate(1 - first.getUTCDay());
    return Array.from({ length: 42 }, (_, index) => { const day = new Date(gridStart); day.setUTCDate(gridStart.getUTCDate() + index); return day.toISOString().slice(0, 10); });
  }, [month]);
  const byDate = useMemo(() => activities.reduce((map, item) => { const list = map.get(item.date) ?? []; list.push(item); map.set(item.date, list); return map; }, new Map<string, Activity[]>()), [activities]);
  const selected = byDate.get(selectedDate) ?? [];
  const today = umrDateKey();

  return <section className="card member-activity-calendar">
    <header className="member-calendar-head"><div><span className="section-kicker">YOUR MUSIC ROOM</span><h2>Activity calendar</h2><p>Sessions, events, payment due dates, confirmed payments and reminders in one place.</p></div><button className="sessions-secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={14}/> Refresh</button></header>
    {error && <p className="micro-note" role="alert">{error}</p>}
    <div className="member-calendar-layout">
      <div className="member-calendar-grid-wrap">
        <div className="member-calendar-month"><button aria-label="Previous month" onClick={() => { const value = moveMonth(month, -1); setMonth(value); setSelectedDate(`${value}-01`); }}><ChevronLeft size={17}/></button><strong>{new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong><button aria-label="Next month" onClick={() => { const value = moveMonth(month, 1); setMonth(value); setSelectedDate(`${value}-01`); }}><ChevronRight size={17}/></button><button className="calendar-today" onClick={() => { setMonth(monthKey(new Date(`${today}T12:00:00Z`))); setSelectedDate(today); }}>Today</button></div>
        <div className="member-calendar-grid" role="group" aria-label="Member activity calendar"><div className="calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><span key={day}>{day}</span>)}</div><div className="calendar-days">{days.map(day=>{const entries=byDate.get(day)??[];return <button key={day} aria-label={`${shortDate(day)}${entries.length?`, ${entries.length} activities`:''}`} aria-pressed={selectedDate===day} className={`calendar-day${day.slice(0,7)!==month?' outside-month':''}${selectedDate===day?' selected':''}${day===today?' today':''}`} onClick={()=>setSelectedDate(day)}><span>{new Date(`${day}T12:00:00Z`).getUTCDate()}</span>{entries.length>0&&<i className="calendar-day-dots">{entries.slice(0,3).map((entry,index)=><b key={`${entry.id}-${index}`} className={`activity-dot ${entry.kind}`}/>)}</i>}</button>})}</div></div>
        <div className="member-calendar-legend"><span><i className="activity-dot session"/>Sessions</span><span><i className="activity-dot event"/>Events</span><span><i className="activity-dot payment"/>Payments</span><span><i className="activity-dot reminder"/>Due / reminders</span></div>
      </div>
      <div className="member-calendar-agenda"><h3>{shortDate(selectedDate)}</h3>{loading&&!activities.length?<p className="sessions-empty">Loading activities…</p>:selected.length?selected.map(item=><article className={`calendar-activity ${item.kind}`} key={item.id}><div className="calendar-activity-icon">{item.kind==='session'?<Music2 size={16}/>:item.kind==='event'?<PartyPopper size={16}/>:item.kind==='payment'?<CreditCard size={16}/>:<Bell size={16}/>}</div><div><strong>{item.title}</strong><small>{item.time?`${item.time} · `:''}{item.detail}</small>{item.href&&<Link href={item.href}>{item.kind==='session'?'Meeting details':item.kind==='event'?'Event details':'View details'} <ChevronRight size={13}/></Link>}</div></article>):<p className="sessions-empty">No activities are recorded for this day.</p>}</div>
    </div>
  </section>;
}
