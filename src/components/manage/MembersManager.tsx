'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import { inviteMember, listMembers, updateMemberProfile, type MemberProfile } from '@/app/(manage)/manage/participants/actions';

const EMPTY_FORM = { full_name: '', phone: '', instrument_or_style: '', experience_level: '', practice_goals: '' };
type FormValues = typeof EMPTY_FORM;

export function MembersManager() {
  const [members, setMembers] = useState<MemberProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState<'invite' | 'edit' | null>(null);
  const [selected, setSelected] = useState<MemberProfile | null>(null);
  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [inviteEmail, setInviteEmail] = useState('');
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
  const openInvite = () => { setDialog('invite'); setSelected(null); setValues(EMPTY_FORM); setInviteEmail(''); setNotice(''); };
  const openEdit = (member: MemberProfile) => {
    setSelected(member);
    setValues({
      full_name: member.full_name,
      phone: member.phone ?? '',
      instrument_or_style: member.instrument_or_style ?? '',
      experience_level: member.experience_level ?? '',
      practice_goals: member.practice_goals ?? '',
    });
    setDialog('edit');
    setNotice('');
  };
  const closeDialog = () => { if (!busy) setDialog(null); };
  const updateValue = (key: keyof FormValues, value: string) => setValues(previous => ({ ...previous, [key]: value }));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      if (dialog === 'invite') {
        const result = await inviteMember(inviteEmail, values.full_name);
        if (!result.ok) { setNotice(result.message); return; }
        setNotice(`Invitation sent to ${result.data.email}. Their member profile will appear after account creation.`);
        setDialog(null);
        setInviteEmail('');
        setValues(EMPTY_FORM);
        return;
      }
      if (dialog === 'edit' && selected) {
        const result = await updateMemberProfile({ user_id: selected.user_id, ...values });
        if (!result.ok) { setNotice(result.message); return; }
        setMembers(previous => previous.map(member => member.user_id === result.data.user_id ? result.data : member));
        setNotice('Member profile saved.');
        setDialog(null);
      }
    } catch {
      setNotice('The request could not be completed. Please try again.');
    } finally {
      setBusy(false);
    }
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
          <button type="button" className="member-edit" onClick={() => openEdit(member)} aria-label={`Edit ${member.full_name || 'member'} profile`}><Pencil size={16} /><span>Edit</span></button>
        </article>)}
      </div> : <div className="members-state"><div className="members-empty-icon"><Plus size={20} /></div><h2>{query ? 'No matching members' : 'No members yet'}</h2><p>{query ? 'Try another name, email, or phone.' : 'Invite a member by email. Their account is created through Supabase Auth; this portal does not set or store their password.'}</p>{!query && <button type="button" className="manage-primary" onClick={openInvite}><Plus size={16} /> Invite first member</button>}</div>}

    {notice && <p className="members-notice" role="status">{notice}<button aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></p>}

    {dialog && <div className="dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(); }}>
      <section className="manage-dialog member-dialog" role="dialog" aria-modal="true" aria-labelledby="member-dialog-title">
        <div className="dialog-head"><div><span className="section-kicker">MEMBERSHIP</span><h2 id="member-dialog-title">{dialog === 'invite' ? 'Invite a member' : 'Edit member profile'}</h2></div><button className="dialog-close" aria-label="Close" onClick={closeDialog}><X size={19} /></button></div>
        <p>{dialog === 'invite' ? 'We’ll send a secure account invitation to their email address.' : 'Update the member profile details below.'}</p>
        <form className="manage-form" onSubmit={submit}>
          {dialog === 'invite' && <label>Email address<input type="email" required maxLength={254} autoComplete="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} /></label>}
          <label>Full name<input required minLength={1} maxLength={120} autoComplete="name" value={values.full_name} onChange={event => updateValue('full_name', event.target.value)} /></label>
          {dialog === 'edit' && <>
            <label>Phone<input type="tel" maxLength={500} autoComplete="tel" value={values.phone} onChange={event => updateValue('phone', event.target.value)} /></label>
            <label>Instrument or style<input maxLength={500} value={values.instrument_or_style} onChange={event => updateValue('instrument_or_style', event.target.value)} /></label>
            <label>Experience level<input maxLength={500} value={values.experience_level} onChange={event => updateValue('experience_level', event.target.value)} /></label>
            <label>Practice goals<textarea maxLength={500} value={values.practice_goals} onChange={event => updateValue('practice_goals', event.target.value)} /></label>
          </>}
          {notice && <p className="login-message" role="alert">{notice}</p>}
          <div className="dialog-actions"><button type="button" className="manage-outline" onClick={closeDialog} disabled={busy}>Cancel</button><button type="submit" className="manage-primary" disabled={busy}>{busy ? 'Saving…' : dialog === 'invite' ? 'Send invitation' : 'Save profile'}</button></div>
        </form>
      </section>
    </div>}
  </section>;
}
