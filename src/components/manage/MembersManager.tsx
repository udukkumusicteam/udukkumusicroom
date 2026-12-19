'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import {
  getMemberDetails, inviteMember, listMembers, resendMemberInvitation, saveBatchMembership, saveMemberMeetingUrl,
  saveSessionMeetingUrl, saveSubscription, updateMemberEmail, updateMemberProfile,
  type MemberDetails, type MemberProfile,
} from '@/app/(manage)/manage/participants/actions';

const EMPTY_FORM = { full_name: '', phone: '', avatar_url: '', instrument_or_style: '', experience_level: '', practice_goals: '', profile_notes: '' };
type FormValues = typeof EMPTY_FORM;
type MemberTab = 'profile' | 'membership' | 'meetings';

export function MembersManager() {
  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<'invite' | 'edit' | null>(null);
  const [selected, setSelected] = useState<MemberProfile | null>(null);
  const [details, setDetails] = useState<MemberDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [tab, setTab] = useState<MemberTab>('profile');
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [emailValue, setEmailValue] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [subscriptionId, setSubscriptionId] = useState('');
  const [subscriptionValues, setSubscriptionValues] = useState({ package_id: '', status: 'active', starts_on: new Date().toISOString().slice(0, 10), renews_on: '', ends_on: '' });
  const [batchMemberId, setBatchMemberId] = useState('');
  const [batchValues, setBatchValues] = useState({ batch_id: '', starts_on: new Date().toISOString().slice(0, 10), ends_on: '' });
  const [memberMeetingUrl, setMemberMeetingUrl] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [sessionMeetingUrl, setSessionMeetingUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const result = await listMembers();
    if (result.ok) setMembers(result.data);
    else setLoadError(result.message);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const filtered = members.filter(member => `${member.full_name} ${member.email ?? ''} ${member.phone ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));
  const openInvite = () => {
    setDialog('invite'); setSelected(null); setDetails(null); setValues(EMPTY_FORM); setInviteEmail(''); setNotice('');
  };
  async function openEdit(member: MemberProfile) {
    setSelected(member); setDetails(null); setDialog('edit'); setTab('profile'); setNotice(''); setDetailsLoading(true);
    setValues({
      full_name: member.full_name, phone: member.phone ?? '', avatar_url: member.avatar_url ?? '',
      instrument_or_style: member.instrument_or_style ?? '', experience_level: member.experience_level ?? '',
      practice_goals: member.practice_goals ?? '', profile_notes: member.profile_notes ?? '',
    });
    setEmailValue(member.email ?? '');
    const result = await getMemberDetails(member.user_id);
    if (!result.ok) setNotice(result.message);
    else {
      setDetails(result.data);
      const subscription = result.data.subscriptions[0];
      setSubscriptionId(subscription?.subscription_id ?? '');
      setSubscriptionValues({
        package_id: subscription?.package_id ?? '', status: subscription?.status ?? 'active',
        starts_on: subscription?.starts_on ?? new Date().toISOString().slice(0, 10),
        renews_on: subscription?.renews_on ?? '', ends_on: subscription?.ends_on ?? '',
      });
      const membership = result.data.batchMemberships[0];
      setBatchMemberId(membership?.batch_member_id ?? '');
      setBatchValues({ batch_id: membership?.batch_id ?? '', starts_on: membership?.starts_on ?? new Date().toISOString().slice(0, 10), ends_on: membership?.ends_on ?? '' });
      setMemberMeetingUrl(result.data.memberMeetingUrl);
      const firstLink = result.data.sessionMeetingLinks[0];
      setSessionId(firstLink?.session_id ?? result.data.sessions[0]?.session_id ?? '');
      setSessionMeetingUrl(firstLink?.join_url ?? '');
    }
    setDetailsLoading(false);
  }
  const closeDialog = () => { if (!busy) setDialog(null); };
  const updateValue = (key: keyof FormValues, value: string) => setValues(previous => ({ ...previous, [key]: value }));
  const setSubscriptionValue = (key: keyof typeof subscriptionValues, value: string) => setSubscriptionValues(previous => ({ ...previous, [key]: value }));
  const setBatchValue = (key: keyof typeof batchValues, value: string) => setBatchValues(previous => ({ ...previous, [key]: value }));
  const setSession = (id: string) => {
    setSessionId(id);
    setSessionMeetingUrl(details?.sessionMeetingLinks.find(link => link.session_id === id)?.join_url ?? '');
  };

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dialog === 'invite') {
      setBusy(true); setNotice('');
      try {
        const result = await inviteMember(inviteEmail, values.full_name);
        if (!result.ok) { setNotice(result.message); return; }
        setNotice(`Invitation sent to ${result.data.email}. Their member profile will appear after they complete account setup.`);
        setDialog(null); setInviteEmail(''); setValues(EMPTY_FORM);
      } catch { setNotice('The request could not be completed. Please try again.'); }
      finally { setBusy(false); }
      return;
    }
    if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await updateMemberProfile({ user_id: selected.user_id, ...values });
      if (!result.ok) { setNotice(result.message); return; }
      setMembers(previous => previous.map(member => member.user_id === result.data.user_id ? result.data : member));
      setSelected(result.data);
      setNotice('Profile details saved.');
    } catch { setNotice('The profile could not be saved. Please try again.'); }
    finally { setBusy(false); }
  }

  async function resendSetupEmail() {
    if (!selected?.email) { setNotice('This member has no email address on the profile.'); return; }
    setBusy(true); setNotice('');
    try {
      const result = await resendMemberInvitation(selected.email);
      setNotice(result.ok ? `A new setup email was requested for ${result.data.email}. If the account is already confirmed, they can use password reset instead.` : result.message);
    } catch { setNotice('The setup email could not be requested.'); }
    finally { setBusy(false); }
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await updateMemberEmail(selected.user_id, emailValue);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Email change requested. The member may need to confirm the new address before it becomes the sign-in email.');
      await load();
    } catch { setNotice('The email change could not be requested.'); }
    finally { setBusy(false); }
  }

  async function submitSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await saveSubscription({
        user_id: selected.user_id, subscription_id: subscriptionId || null, package_id: subscriptionValues.package_id,
        status: subscriptionValues.status as 'active' | 'paused' | 'cancelled' | 'expired', starts_on: subscriptionValues.starts_on,
        renews_on: subscriptionValues.renews_on || null, ends_on: subscriptionValues.ends_on || null,
      });
      if (!result.ok) { setNotice(result.message); return; }
      setSubscriptionId(result.data.subscription_id); setNotice('Membership record saved. This does not record or confirm payment.');
      const refreshed = await getMemberDetails(selected.user_id); if (refreshed.ok) setDetails(refreshed.data);
    } catch { setNotice('Membership could not be saved.'); }
    finally { setBusy(false); }
  }

  async function submitBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await saveBatchMembership({ user_id: selected.user_id, batch_member_id: batchMemberId || null, batch_id: batchValues.batch_id, starts_on: batchValues.starts_on, ends_on: batchValues.ends_on || null });
      if (!result.ok) { setNotice(result.message); return; }
      setBatchMemberId(result.data.batch_member_id); setNotice('Batch assignment saved.');
      const refreshed = await getMemberDetails(selected.user_id); if (refreshed.ok) setDetails(refreshed.data);
    } catch { setNotice('Batch assignment could not be saved.'); }
    finally { setBusy(false); }
  }

  async function saveDefaultMeeting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await saveMemberMeetingUrl(selected.user_id, memberMeetingUrl);
      if (!result.ok) { setNotice(result.message); return; }
      setMemberMeetingUrl(result.data.join_url ?? ''); setNotice(result.data.join_url ? 'Member default Google Meet link saved.' : 'Member default link removed.');
      const refreshed = await getMemberDetails(selected.user_id); if (refreshed.ok) setDetails(refreshed.data);
    } catch { setNotice('Member meeting link could not be saved.'); }
    finally { setBusy(false); }
  }

  async function savePerSessionMeeting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || !sessionId) return;
    setBusy(true); setNotice('');
    try {
      const result = await saveSessionMeetingUrl(selected.user_id, sessionId, sessionMeetingUrl);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice(result.data.join_url ? 'Session-specific Google Meet link saved.' : 'Session-specific link removed.');
      const refreshed = await getMemberDetails(selected.user_id);
      if (refreshed.ok) {
        setDetails(refreshed.data);
        setSessionMeetingUrl(refreshed.data.sessionMeetingLinks.find(link => link.session_id === sessionId)?.join_url ?? '');
      }
    } catch { setNotice('Session-specific meeting link could not be saved.'); }
    finally { setBusy(false); }
  }

  return <section className="members-manager" aria-labelledby="members-title">
    <div className="members-toolbar">
      <label className="manage-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search members" aria-label="Search members" /></label>
      <span className="members-count">{members.length} {members.length === 1 ? 'member' : 'members'}</span>
      <button type="button" className="manage-primary" onClick={openInvite}><Plus size={16} /> Invite member</button>
    </div>

    {loadError ? <div className="members-state" role="alert"><h2>Members couldn’t be loaded</h2><p>{loadError}</p><button className="manage-outline" onClick={() => void load()}><RefreshCw size={15} /> Try again</button></div>
      : loading ? <div className="members-state" aria-live="polite"><div className="state-skeleton" /><p>Loading member profiles…</p></div>
      : filtered.length ? <div className="members-list">
        {filtered.map(member => <article className="member-row" key={member.user_id}>
          <div className="member-avatar" aria-hidden="true">{member.full_name.trim().charAt(0).toUpperCase() || '?'}</div>
          <div className="member-main"><strong>{member.full_name || 'Name not set'}</strong><span>{member.email || 'No email on profile'}</span><small>{member.phone || 'Phone not provided'}{member.instrument_or_style ? ` · ${member.instrument_or_style}` : ''}</small></div>
          <time dateTime={member.created_at}>Added {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(member.created_at))}</time>
          <button type="button" className="member-edit" onClick={() => void openEdit(member)} aria-label={`Manage ${member.full_name || 'member'}`}><Pencil size={16} /><span>Manage</span></button>
        </article>)}
      </div> : <div className="members-state"><div className="members-empty-icon"><Plus size={20} /></div><h2>{query ? 'No matching members' : 'No members yet'}</h2><p>{query ? 'Try another name, email, or phone.' : 'Invite a member by email. Their account is created through Supabase Auth; this portal does not set or store their password.'}</p>{!query && <button type="button" className="manage-primary" onClick={openInvite}><Plus size={16} /> Invite first member</button>}</div>}

    {notice && <p className="members-notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></p>}

    {dialog && <div className="dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(); }}>
      <section className="manage-dialog member-dialog" role="dialog" aria-modal="true" aria-labelledby="member-dialog-title">
        <div className="dialog-head"><div><span className="section-kicker">MEMBERSHIP</span><h2 id="member-dialog-title">{dialog === 'invite' ? 'Invite a member' : `Manage ${selected?.full_name || 'member'}`}</h2></div><button className="dialog-close" aria-label="Close" onClick={closeDialog}><X size={19} /></button></div>
        {dialog === 'invite' ? <>
          <p>We’ll send a secure account invitation to their email address.</p>
          <form className="manage-form" onSubmit={submitProfile}>
            <label>Email address<input type="email" required maxLength={254} autoComplete="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>
            <label>Full name<input required minLength={1} maxLength={120} autoComplete="name" value={values.full_name} onChange={event => updateValue('full_name', event.target.value)} /></label>
            {notice && <p className="login-message" role="alert">{notice}</p>}
            <div className="dialog-actions"><button type="button" className="manage-outline" onClick={closeDialog} disabled={busy}>Cancel</button><button type="submit" className="manage-primary" disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button></div>
          </form>
        </> : <>
          <div className="member-tabs" role="tablist" aria-label="Member details">
            {(['profile', 'membership', 'meetings'] as MemberTab[]).map(item => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>{item === 'profile' ? 'Profile' : item === 'membership' ? 'Membership' : 'Google Meet'}</button>)}
          </div>
          {detailsLoading ? <div className="members-state"><div className="state-skeleton" /><p>Loading member details…</p></div> : !details ? <div className="members-state" role="alert"><p>{notice || 'Member details are unavailable.'}</p></div> : <>
            {tab === 'profile' && <div className="member-detail-panel">
              <form className="manage-form" onSubmit={submitProfile}>
                <label>Full name<input required maxLength={120} autoComplete="name" value={values.full_name} onChange={event => updateValue('full_name', event.target.value)} /></label>
                <label>Phone<input type="tel" maxLength={1000} autoComplete="tel" value={values.phone} onChange={event => updateValue('phone', event.target.value)} /></label>
                <label>Avatar image URL<input type="url" maxLength={1000} value={values.avatar_url} onChange={event => updateValue('avatar_url', event.target.value)} placeholder="https://…" /></label>
                <label>Instrument or style<input maxLength={1000} value={values.instrument_or_style} onChange={event => updateValue('instrument_or_style', event.target.value)} /></label>
                <label>Experience level<input maxLength={1000} value={values.experience_level} onChange={event => updateValue('experience_level', event.target.value)} /></label>
                <label>Practice goals<textarea maxLength={1000} value={values.practice_goals} onChange={event => updateValue('practice_goals', event.target.value)} /></label>
                <label>Team notes<textarea maxLength={1000} value={values.profile_notes} onChange={event => updateValue('profile_notes', event.target.value)} /></label>
                <button type="submit" className="manage-primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile details'}</button>
              </form>
              <form className="manage-form member-email-form" onSubmit={submitEmail}>
                <label>Account email<input type="email" required maxLength={254} autoComplete="email" value={emailValue} onChange={event => setEmailValue(event.target.value)} /></label>
                <p className="micro-note">Email changes use Supabase Auth and may require confirmation by the member. Passwords are changed only by the member through password reset.</p>
                <button type="submit" className="manage-outline" disabled={busy || emailValue.trim().toLowerCase() === (selected?.email ?? '').toLowerCase()}>{busy ? 'Working…' : 'Request email change'}</button>
                <button type="button" className="manage-outline" onClick={() => void resendSetupEmail()} disabled={busy || !selected?.email}>{busy ? 'Working…' : 'Resend account setup email'}</button>
              </form>
            </div>}
            {tab === 'membership' && <div className="member-detail-panel">
              <form className="manage-form" onSubmit={submitSubscription}>
                <h3>Package and subscription</h3>
                <label>Package<select required value={subscriptionValues.package_id} onChange={event => setSubscriptionValue('package_id', event.target.value)}><option value="">Choose a package</option>{details.packages.map(item => <option key={item.package_id} value={item.package_id}>{item.name}</option>)}</select></label>
                <label>Status<select value={subscriptionValues.status} onChange={event => setSubscriptionValue('status', event.target.value)}>{['active','paused','cancelled','expired'].map(status => <option key={status} value={status}>{status}</option>)}</select></label>
                <label>Starts on<input type="date" required value={subscriptionValues.starts_on} onChange={event => setSubscriptionValue('starts_on', event.target.value)} /></label>
                <label>Renews on<input type="date" value={subscriptionValues.renews_on} onChange={event => setSubscriptionValue('renews_on', event.target.value)} /></label>
                <label>Ends on<input type="date" value={subscriptionValues.ends_on} onChange={event => setSubscriptionValue('ends_on', event.target.value)} /></label>
                <p className="micro-note">This records membership data only. It does not verify payment or trigger cashback.</p>
                <button type="submit" className="manage-primary" disabled={busy || !subscriptionValues.package_id}>{busy ? 'Saving…' : subscriptionId ? 'Update subscription' : 'Add subscription record'}</button>
              </form>
              <form className="manage-form" onSubmit={submitBatch}>
                <h3>Batch assignment</h3>
                <label>Batch<select required value={batchValues.batch_id} onChange={event => setBatchValue('batch_id', event.target.value)}><option value="">Choose a batch</option>{details.batches.map(item => <option key={item.batch_id} value={item.batch_id}>{item.name}</option>)}</select></label>
                <label>Starts on<input type="date" required value={batchValues.starts_on} onChange={event => setBatchValue('starts_on', event.target.value)} /></label>
                <label>Ends on<input type="date" value={batchValues.ends_on} onChange={event => setBatchValue('ends_on', event.target.value)} /></label>
                <button type="submit" className="manage-primary" disabled={busy || !batchValues.batch_id}>{busy ? 'Saving…' : batchMemberId ? 'Update batch assignment' : 'Assign to batch'}</button>
              </form>
              <div className="member-history"><h3>Recorded subscriptions</h3>{details.subscriptions.length ? details.subscriptions.map(item => <p key={item.subscription_id}>{details.packages.find(pkg => pkg.package_id === item.package_id)?.name ?? 'Package'} · {item.status} · starts {item.starts_on}</p>) : <p>No subscriptions recorded.</p>}<h3>Recorded batch assignments</h3>{details.batchMemberships.length ? details.batchMemberships.map(item => <p key={item.batch_member_id}>{details.batches.find(batch => batch.batch_id === item.batch_id)?.name ?? 'Batch'} · {item.starts_on}{item.ends_on ? ` — ${item.ends_on}` : ' — current'}</p>) : <p>No batch assignments recorded.</p>}</div>
            </div>}
            {tab === 'meetings' && <div className="member-detail-panel">
              <form className="manage-form" onSubmit={saveDefaultMeeting}>
                <h3>Reusable member-specific link</h3>
                <label>Google Meet URL<input type="url" placeholder="https://meet.google.com/..." value={memberMeetingUrl} onChange={event => setMemberMeetingUrl(event.target.value)} /></label>
                <p className="micro-note">Used when this member has no link for a specific scheduled session. Paste a link created in Google Meet; this portal does not create links or verify attendance.</p>
                <button type="submit" className="manage-primary" disabled={busy}>{busy ? 'Saving…' : memberMeetingUrl ? 'Save member link' : 'Remove member link'}</button>
              </form>
              <form className="manage-form" onSubmit={savePerSessionMeeting}>
                <h3>Link for one scheduled session</h3>
                <label>Session<select required value={sessionId} onChange={event => setSession(event.target.value)}><option value="">Choose a session</option>{details.sessions.map(item => <option key={item.session_id} value={item.session_id}>{item.title} · {new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(item.starts_at))}</option>)}</select></label>
                <label>Google Meet URL<input type="url" placeholder="https://meet.google.com/..." value={sessionMeetingUrl} onChange={event => setSessionMeetingUrl(event.target.value)} /></label>
                <p className="micro-note">This link takes precedence over the member-specific reusable link and the shared session link.</p>
                <button type="submit" className="manage-primary" disabled={busy || !sessionId}>{busy ? 'Saving…' : sessionMeetingUrl ? 'Save session link' : 'Remove session link'}</button>
              </form>
            </div>}
          </>}
        </>}
        {notice && dialog === 'edit' && <p className="members-notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></p>}
        {dialog === 'edit' && <div className="dialog-actions"><button type="button" className="manage-outline" onClick={closeDialog} disabled={busy}>Close</button></div>}
      </section>
    </div>}
  </section>;
}
