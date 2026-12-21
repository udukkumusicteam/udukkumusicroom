'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Activity, ArrowRight, Bell, CalendarDays, ChevronDown,
  CreditCard, Download, LayoutDashboard, Menu, Megaphone, MoreHorizontal,
  Plus, Search, Settings, ShieldCheck, Users, WalletCards, X, Pencil, Trash2,
} from 'lucide-react';
import { emptyPortalData, PortalData, PortalRecord, readPortalData, writePortalData } from '@/lib/portal-demo-store';
import { signOutFromPortal } from '@/lib/queries/auth';
import { ParticipantsConsole } from '@/components/manage/ParticipantsConsole';
import { AttendanceConsole } from '@/components/manage/AttendanceConsole';
import { SessionsConsole } from '@/components/manage/SessionsConsole';
import { BatchesConsole } from '@/components/manage/BatchesConsole';
import { CashbackConsole } from '@/components/manage/CashbackConsole';
import { PaymentsConsole } from '@/components/manage/PaymentsConsole';
import { CommunityConsole } from '@/components/manage/CommunityConsole';
import { getOverviewCounts } from '@/app/(manage)/manage/overview/actions';
import { SettingsConsole } from '@/components/manage/SettingsConsole';

type Item = { label: string; icon: typeof LayoutDashboard };
type Field = { key: string; label: string; type?: string; required?: boolean; options?: string[]; source?: string; help?: string };
const items: Item[] = [
  { label: 'Overview', icon: LayoutDashboard }, { label: 'Participants', icon: Users },
  { label: 'Attendance', icon: Activity }, { label: 'Batches', icon: Users },
  { label: 'Sessions', icon: CalendarDays }, { label: 'Cashback', icon: WalletCards },
  { label: 'Payments', icon: CreditCard }, { label: 'Community', icon: Megaphone },
  { label: 'Settings', icon: Settings },
];
const paths: Record<string, string> = {
  Overview: '/manage', Participants: '/manage/participants', Attendance: '/manage/attendance',
  Batches: '/manage/batches', Sessions: '/manage/sessions', Cashback: '/manage/cashback',
  Payments: '/manage/payments', Community: '/manage/community', Analytics: '/manage/analytics', Settings: '/manage/settings',
};
const content: Record<string, { eyebrow: string; title: string; detail: string; action: string; fields: Field[] }> = {
  Participants: { eyebrow: 'MEMBERSHIP', title: 'Members', detail: 'Invite members and manage their profiles.', action: 'Invite member', fields: [
    { key: 'name', label: 'Name', required: true }, { key: 'email', label: 'Email', type: 'email' },
    { key: 'package', label: 'Package', type: 'select', options: ['Habit 8-Day', 'Habit 12-Day', 'Habit 24-Day'] },
  ] },
  Batches: { eyebrow: 'PRACTICE GROUPS', title: 'Batches', detail: 'Organize participants and facilitators into practice groups.', action: 'Create batch', fields: [
    { key: 'name', label: 'Batch name', required: true }, { key: 'facilitator', label: 'Facilitator name' },
  ] },
  Sessions: { eyebrow: 'SCHEDULING', title: 'Sessions', detail: 'Create and manage scheduled sessions.', action: 'Schedule session', fields: [
    { key: 'title', label: 'Session name', required: true }, { key: 'startsAt', label: 'Date and time', type: 'datetime-local', required: true },
    { key: 'batchId', label: 'Batch', type: 'relation', source: 'Batches' }, { key: 'meetingUrl', label: 'Meeting link', type: 'url' },
  ] },
  Attendance: { eyebrow: 'PRACTICE RECORDS', title: 'Attendance', detail: 'Record and verify session attendance, checkpoints, and presence evidence.', action: '', fields: [] },
  Cashback: { eyebrow: 'REWARDS & PAYOUTS', title: 'Cashback', detail: 'Review the attendance bands stated in the UMR brochure.', action: '', fields: [] },
  Payments: { eyebrow: 'FINANCE', title: 'Payments', detail: 'Review payment records and references.', action: 'Add payment record', fields: [
    { key: 'participantId', label: 'Participant', type: 'relation', source: 'Participants' },
    { key: 'reference', label: 'Reference', required: true }, { key: 'amount', label: 'Amount (INR)', type: 'number' },
  ] },
  Community: { eyebrow: 'COMMUNITY', title: 'Community', detail: 'Manage announcements and events.', action: 'Create announcement', fields: [
    { key: 'title', label: 'Draft title', required: true }, { key: 'message', label: 'Draft message', type: 'textarea', required: true },
  ] },
  Analytics: { eyebrow: 'REPORTING', title: 'Analytics', detail: 'Explore participant, session, attendance, payment, and community activity.', action: '', fields: [] },
  Settings: { eyebrow: 'PORTAL CONFIGURATION', title: 'Settings', detail: 'Manage portal settings.', action: 'Save settings', fields: [
    { key: 'supportEmail', label: 'Support email', type: 'email' }, { key: 'timezone', label: 'Display timezone', type: 'select', options: ['Asia/Kolkata', 'UTC'] },
  ] },
};

function displayField(key: string, value: string, data: PortalData): string {
  if (key === 'participantId') return data.Participants.find(row => row.id === value)?.fields.name || 'Participant unavailable';
  if (key === 'sessionId') return data.Sessions.find(row => row.id === value)?.fields.title || 'Session unavailable';
  if (key === 'batchId') return data.Batches.find(row => row.id === value)?.fields.name || 'Batch unavailable';
  if (key === 'startsAt' && value) return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  return value;
}

export default function ManagePage() {
  const pathname = usePathname();
  const router = useRouter();
  const active = pathname.startsWith('/manage/settings') ? 'Settings' : items.find(({ label }) => paths[label] === pathname)?.label ?? 'Overview';
  const [data, setData] = useState<PortalData>(emptyPortalData);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [editId, setEditId] = useState('');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [overviewCounts, setOverviewCounts] = useState<{ participants: number; activeMemberships: number; batches: number; upcomingSessions: number; attendanceRecords: number; communityItems: number } | null>(null);
  const [overviewError, setOverviewError] = useState('');
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewRefresh, setOverviewRefresh] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const config = content[active] ?? { eyebrow: 'YOUR MUSIC ROOM', title: 'Overview', detail: 'Your Music Room at a glance.', action: '', fields: [] };

  useEffect(() => { setData(readPortalData()); setReady(true); }, []);
  useEffect(() => { if (ready) writePortalData(data); }, [data, ready]);
  useEffect(() => {
    if (active !== 'Overview') return;
    let cancelled = false;
    setOverviewLoading(true);
    setOverviewError('');
    void getOverviewCounts().then(result => {
      if (cancelled) return;
      if (result.ok) setOverviewCounts(result.data);
      else setOverviewError(result.message);
      setOverviewLoading(false);
    }).catch(() => {
      if (!cancelled) { setOverviewError('Analytics could not be loaded. Please try again.'); setOverviewLoading(false); }
    });
    return () => { cancelled = true; };
  }, [active, overviewRefresh]);
  const records = data[active] ?? emptyPortalData.Participants;
  const filtered = useMemo(() => records.filter(row => JSON.stringify(row.fields).toLowerCase().includes(search.toLowerCase())), [records, search]);
  const notify = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(''), 3000); };
  const select = (label: string) => { router.push(paths[label] ?? '/manage'); setMenuOpen(false); setSearch(''); };
  const openCreate = (row?: PortalRecord) => { setEditId(row?.id ?? ''); setValues(row ? { ...row.fields } : {}); setDialog(true); };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const row: PortalRecord = { id: editId || crypto.randomUUID(), createdAt: editId ? (records.find(item => item.id === editId)?.createdAt ?? new Date().toISOString()) : new Date().toISOString(), fields: values };
    setData(previous => ({ ...previous, [active]: editId ? previous[active].map(item => item.id === editId ? row : item) : [row, ...previous[active]] }));
    setDialog(false); setValues({}); setEditId(''); notify('Saved.');
  };
  const remove = (id: string) => { if (window.confirm('Delete this entry? This cannot be undone.')) setData(previous => ({ ...previous, [active]: previous[active].filter(row => row.id !== id) })); };
  const exportCsv = () => {
    if (!records.length) { notify('There are no entries to export.'); return; }
    const keys = Object.keys(config.fields.length ? Object.fromEntries(config.fields.map(field => [field.key, ''])) : records[0].fields);
    const csv = [keys.join(','), ...records.map(row => keys.map(key => `"${displayField(key, row.fields[key] ?? '', data).replaceAll('"', '""')}"`).join(','))].join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = `${active.toLowerCase()}.csv`; link.click(); URL.revokeObjectURL(link.href);
  };
  const clearPreview = () => { if (window.confirm('Clear all entries? This cannot be undone.')) { setData(emptyPortalData); notify('Entries cleared.'); } };
  const signOut = async () => { await signOutFromPortal(); router.push('/login/team'); };

  return <main className="manage-shell">
    <aside className={`manage-sidebar ${menuOpen ? 'manage-sidebar-open' : ''}`}>
      <div className="manage-brand"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={138} height={37} priority /></div>
      <div className="manage-label">MUSIC ROOM <span>TEAM PORTAL</span></div>
      <nav className="manage-nav" aria-label="Management navigation">{items.map(({ label, icon: Icon }) => <button key={label} className={active === label ? 'current' : ''} onClick={() => select(label)} aria-current={active === label ? 'page' : undefined}><Icon size={17} /><span>{label}</span>{active === label && <i />}</button>)}</nav>
      <div className="manage-side-footer"><button className="manage-signout" onClick={() => { void signOut(); }}>Sign out <ArrowRight size={14} /></button></div>
    </aside>
    {menuOpen && <button className="manage-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
    <section className="manage-main">
      <header className="manage-topbar"><button className="manage-menu" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={21} /></button><div className="manage-crumb">Team portal <span>/</span> <b>{active}</b></div><div className="manage-top-actions"><button aria-label="Notifications" onClick={() => notify('You have no new notifications.')}><Bell size={18} /></button><button className="manage-user" onClick={() => select('Settings')}><span className="staff-avatar"><ShieldCheck size={16} /></span><span>Udukku team</span><ChevronDown size={14} /></button></div></header>
      <div className="manage-content">
        {active !== 'Sessions' && active !== 'Batches' && active !== 'Cashback' && active !== 'Payments' && active !== 'Community' && active !== 'Settings' && <div className="manage-page-heading"><div><div className="section-kicker">{active === 'Overview' ? 'YOUR MUSIC ROOM' : config.eyebrow}</div><h1>{active === 'Overview' ? 'Overview' : config.title}</h1><p>{config.detail}</p></div>{config.action && active !== 'Participants' && <button className="manage-primary" onClick={() => openCreate()}><Plus size={16} />{config.action}</button>}</div>}
        {active === 'Batches' ? <BatchesConsole /> : active === 'Sessions' ? <SessionsConsole /> : active === 'Payments' ? <PaymentsConsole /> : active === 'Community' ? <CommunityConsole /> : active === 'Settings' ? <SettingsConsole /> : active === 'Participants' ? <ParticipantsConsole /> : active === 'Attendance' ? <AttendanceConsole /> : active === 'Overview' ? <>
          {overviewError ? <div className="members-state" role="alert"><h2>Overview analytics unavailable</h2><p>{overviewError}</p><button className="manage-outline" onClick={() => { setOverviewCounts(null); setOverviewRefresh(value => value + 1); }}>Try again</button></div> : null}
          <div className="manage-metrics" aria-live="polite">{[
            { label: 'Participants', count: overviewCounts?.participants, route: 'Participants', note: 'member accounts' },
            { label: 'Active memberships', count: overviewCounts?.activeMemberships, route: 'Participants', note: 'current records' },
            { label: 'Active batches', count: overviewCounts?.batches, route: 'Batches', note: 'groups' },
            { label: 'Upcoming sessions', count: overviewCounts?.upcomingSessions, route: 'Sessions', note: 'scheduled' },
            { label: 'Attendance records', count: overviewCounts?.attendanceRecords, route: 'Attendance', note: 'records' },
            { label: 'Community items', count: overviewCounts?.communityItems, route: 'Community', note: 'announcements and events' },
          ].map(metric => <button className="manage-metric" key={metric.label} onClick={() => select(metric.route)}><span>{metric.label}</span><strong>{overviewLoading ? '—' : metric.count ?? 0}</strong><small>{metric.note} <ArrowRight size={13} /></small></button>)}</div>
          <div className="manage-shortcuts">{['Participants','Attendance','Batches','Sessions','Cashback','Payments','Community','Analytics','Settings'].map(label => <button key={label} onClick={() => select(label)}><span><strong>{label}</strong><small>Open {label.toLowerCase()} workspace</small></span><ArrowRight size={15} /></button>)}</div>
        </> : active === 'Cashback' ? <CashbackConsole /> : active === 'Analytics' ? <>
          <div className="manage-metrics">{['Participants','Batches','Sessions','Attendance','Payments','Community'].map(label => <div className="manage-metric" key={label}><span>{label}</span><strong>{data[label].length}</strong><small>entries</small></div>)}</div>
        </> : <>
          <div className="manage-toolbar"><label className="manage-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder={`Search ${active.toLowerCase()}`} aria-label={`Search ${active.toLowerCase()}`} /></label><button className="manage-outline" onClick={exportCsv}><Download size={15} /> Export CSV</button><button className="dots-button" aria-label="Clear all entries" onClick={clearPreview}><MoreHorizontal size={19} /></button></div>
          {active === 'Settings' && <div className="manage-settings-actions"><button className="manage-outline" onClick={clearPreview}><Trash2 size={15} /> Clear all entries</button></div>}
          <section className="manage-record-panel"><div className="record-panel-head"><div><span className="section-kicker">{active.toUpperCase()}</span><h2>{active === 'Payments' ? 'Unverified references' : active === 'Community' ? 'Unpublished drafts' : `${active} entries`}</h2></div><span className="record-count">{filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}</span></div>
            {filtered.length ? <div className="manage-record-list">{filtered.map(row => <article className="manage-record-item" key={row.id}><div><strong>{row.fields.name || row.fields.title || row.fields.reference || row.fields.package || 'Entry'}</strong><span className="manage-record-date">Saved {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(row.createdAt))}</span><dl>{Object.entries(row.fields).filter(([,value]) => value).map(([key,value]) => <div key={key}><dt>{key.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`)}</dt><dd>{displayField(key,value,data)}</dd></div>)}</dl></div><div className="manage-row-actions"><button aria-label="Edit entry" onClick={() => openCreate(row)}><Pencil size={15} /></button><button aria-label="Delete entry" onClick={() => remove(row.id)}><Trash2 size={15} /></button></div></article>)}</div> : <div className="record-empty"><div className="record-empty-symbol">{active === 'Payments' ? <CreditCard size={24} /> : active === 'Community' ? <Megaphone size={24} /> : active === 'Attendance' ? <Activity size={24} /> : <Users size={24} />}</div><h3>{search ? 'No matching entries' : `No ${active.toLowerCase()} entries yet`}</h3><p>{search ? 'Try a different search.' : 'Use the action above to add an entry.'}</p>{config.action && <button className="manage-primary" onClick={() => openCreate()}><Plus size={15} />{config.action}</button>}</div>}
          </section>
        </>}
      </div>
    </section>
    {dialog && <div className="dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDialog(false); }}><section className="manage-dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><div className="dialog-head"><div><span className="section-kicker">{active.toUpperCase()}</span><h2 id="dialog-title">{editId ? 'Edit' : config.action}</h2></div><button className="dialog-close" aria-label="Close" onClick={() => setDialog(false)}><X size={19} /></button></div><p>{config.detail}</p><form className="manage-form" onSubmit={save}>{config.fields.map(field => {
      const relationRows = field.source ? data[field.source] : [];
      const inputValue = values[field.key] ?? '';
      return <label key={field.key}>{field.label}{field.type === 'textarea' ? <textarea required={field.required} value={inputValue} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))} /> : field.type === 'select' || field.type === 'relation' ? <select required={field.required} value={inputValue} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))}><option value="">{field.type === 'relation' ? 'Select an entry' : 'Select an option'}</option>{(field.options ?? relationRows?.map(row => ({ value: row.id, label: row.fields.name || row.fields.title || 'Untitled entry' })) ?? []).map((option: string | { value: string; label: string }) => typeof option === 'string' ? <option key={option} value={option}>{option}</option> : <option key={option.value} value={option.value}>{option.label}</option>)}</select> : <input required={field.required} type={field.type ?? 'text'} value={inputValue} onChange={event => setValues(previous => ({ ...previous, [field.key]: event.target.value }))} />}{field.help && <small>{field.help}</small>}</label>;
    })}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={() => setDialog(false)}>Cancel</button><button type="submit" className="manage-primary">Save</button></div></form></section></div>}
    {notice && <div className="manage-toast" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></div>}
  </main>;
}
