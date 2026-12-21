'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Check, RefreshCw, Save } from 'lucide-react';
import { getMemberHome, updateMyMemberProfile, type MemberHomeData } from '@/lib/queries/member-home';

type ProfileFields = { full_name: string; phone: string; whatsapp_number: string; city: string; instrument_or_style: string; experience_level: string; musical_goals: string };
const empty: ProfileFields = { full_name: '', phone: '', whatsapp_number: '', city: '', instrument_or_style: '', experience_level: '', musical_goals: '' };
export function MemberProfilePanel() {
  const [data, setData] = useState<MemberHomeData | null>(null);
  const [form, setForm] = useState<ProfileFields>(empty);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function load() {
    setLoading(true); setError('');
    const result = await getMemberHome();
    if (result.status === 'ready' && result.data) {
      setData(result.data);
      setForm({ full_name: result.data.participant.full_name, phone: result.data.participant.phone ?? '', whatsapp_number: result.data.participant.whatsapp_number ?? '', city: result.data.participant.city ?? '', instrument_or_style: result.data.participant.instrument_or_style ?? '', experience_level: result.data.participant.experience_level ?? '', musical_goals: result.data.participant.musical_goals ?? '' });
    } else setError(result.status === 'ready' ? 'Your participant record is not linked to this account.' : result.status === 'error' ? result.message : 'Sign in to manage your profile.');
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setNotice(''); setError('');
    const result = await updateMyMemberProfile(form);
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    setNotice(result.message); await load();
  }
  if (loading) return <section className="card state-panel" aria-live="polite">Loading your profile…</section>;
  if (!data) return <section className="card state-panel" role="alert"><p>{error}</p><button className="secondary-button" onClick={() => void load()}><RefreshCw size={15}/> Retry</button></section>;
  const field = (key: keyof ProfileFields, label: string, type = 'text', maxLength?: number) => <label key={key}>{label}<input type={type} maxLength={maxLength} value={form[key]} onChange={event => setForm(current => ({ ...current, [key]: event.target.value }))}/></label>;
  return <div className="inner-grid">
    <form className="card wide-card member-profile-form" onSubmit={save}>
      <div className="card-top"><div><div className="section-kicker">PERSONAL DETAILS</div><h2>Your profile</h2></div><span className="muted-small">Member ID · {data.participant.participant_code}</span></div>
      {error && <p className="sessions-alert" role="alert">{error}</p>}{notice && <p className="sessions-notice" role="status"><Check size={15}/>{notice}</p>}
      <div className="member-profile-fields">{field('full_name','Full name','text',120)}{field('phone','Phone number','tel',40)}{field('whatsapp_number','WhatsApp number','tel',40)}{field('city','City','text',120)}{field('instrument_or_style','Instrument or musical interest','text',160)}{field('experience_level','Experience level','text',120)}<label className="member-profile-wide">Musical goals<textarea maxLength={1000} rows={4} value={form.musical_goals} onChange={event => setForm(current => ({ ...current, musical_goals: event.target.value }))}/></label><label>Email address<input value={data.participant.email ?? 'Not provided'} readOnly/><small>Email changes require secure verification. Contact the Udukku team to request an update.</small></label></div>
      <footer className="form-actions"><button className="sessions-primary" disabled={busy}>{busy ? 'Saving…' : <><Save size={15}/> Save profile</>}</button></footer>
    </form>
    <section className="card"><div className="section-kicker">MEMBERSHIP</div><h2>Your Music Room details</h2>{data.membership ? <dl className="member-info-list"><dt>Package</dt><dd>{data.membership.package_name_snapshot}</dd><dt>Status</dt><dd>{data.membership.status.replaceAll('_',' ')}</dd><dt>Started</dt><dd>{data.membership.starts_on}</dd><dt>Ends</dt><dd>{data.membership.ends_on ?? 'Ongoing'}</dd></dl> : <p className="body-copy">No active membership details are linked to this account.</p>}</section>
    <section className="card"><div className="section-kicker">MUSIC & PRACTICE</div><h2>Your musical journey</h2><p className="body-copy">These personal details help the Udukku team support your practice. Only your own linked participant record can be changed here.</p><span className="muted-small">Experience level: {data.participant.experience_level || 'Not set'}</span></section>
  </div>;
}
