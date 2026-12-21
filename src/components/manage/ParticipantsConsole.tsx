'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Columns3, ExternalLink, Mail, Pencil, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { updateMemberEmail } from '@/app/(manage)/manage/participants/actions';
import { assignParticipant, getBatches, transferParticipant, type BatchesDashboard } from '@/app/(manage)/manage/batches/actions';
import {
  addParticipantNote, cancelParticipantMembership, completeParticipantOnboarding, configurePackageActivationPayment, createParticipantLead, deleteParticipantLoginAccount, deleteParticipantCompletely,
  getParticipantTimeline, logParticipantCommunication, getEnrollmentOptions,
  getParticipantPermissions, getParticipantPrivateDetails, getPendingClientSignupApprovals, reviewClientSignupApproval, inviteExistingParticipant, listCanonicalParticipants, type ClientSignupApproval,
  pauseParticipantMembership, prepareParticipantEnrollment, resumeParticipantMembership,
  saveParticipantPrivateDetails, setParticipantAdministrativeStatus, updateCanonicalParticipant,
  type NewParticipant, type ParticipantListItem,
} from '@/app/(manage)/manage/participants/canonical-actions';

type View = 'profile' | 'edit' | 'enrol' | 'batch_assign' | 'erase' | 'lead' | 'private' | 'pause' | 'cancel' | 'note' | 'message' | null;
const baseForm: NewParticipant = { full_name: '', email: '', phone: '', whatsapp_number: '', city: '', registration_date: new Date().toISOString().slice(0,10), instrument_or_style: '', experience_level: '', musical_goals: '', returning_after_break: null, practice_requirements: '', enquiry_details: '', registration_source: '' };
const columns = [
  ['participant_code','Participant ID'], ['email','Email'], ['phone','Phone'], ['package','Package'], ['batch','Batch'],
  ['facilitator','Facilitator'], ['membership','Membership'], ['membership_start','Subscription start'], ['membership_end','Renewal / end'], ['attendance','Attendance this month'], ['cashback','Cashback'], ['payment','Payment status'], ['joined','Date joined'],
] as const;
type Column = typeof columns[number][0];

export function ParticipantsConsole() {
  const router = useRouter();
  const [people, setPeople] = useState<ParticipantListItem[]>([]);
  const [signupApprovals,setSignupApprovals]=useState<ClientSignupApproval[]>([]);
  const [approvalError,setApprovalError]=useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [registrationFilter, setRegistrationFilter] = useState('all');
  const [membershipFilter, setMembershipFilter] = useState('all');
  const [packageFilter, setPackageFilter] = useState('all');
  const [batchFilter, setBatchFilter] = useState('all');
  const [facilitatorFilter, setFacilitatorFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [cashbackFilter, setCashbackFilter] = useState('all');
  const [attendanceFilter, setAttendanceFilter] = useState('all');
  const [joinedAfter, setJoinedAfter] = useState('');
  const [joinedBefore, setJoinedBefore] = useState('');
  const [expiryBefore, setExpiryBefore] = useState('');
  const [visible, setVisible] = useState<Column[]>(columns.map(([key]) => key));
  const [showColumns, setShowColumns] = useState(false);
  const [selected, setSelected] = useState<ParticipantListItem | null>(null);
  const [view, setView] = useState<View>(null);
  const [values, setValues] = useState<NewParticipant>(baseForm);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [possibleDuplicates, setPossibleDuplicates] = useState<ParticipantListItem[]>([]);
  const [packages, setPackages] = useState<Array<{ package_id:string; name:string; code:string; monthly_fee_paise:number; requires_payment_before_activation:boolean; activation_requirement_configured:boolean }>>([]);
  const [batches, setBatches] = useState<Array<{ batch_id:string; name:string; active:boolean; capacity:number|null }>>([]);
  const [enrollment, setEnrollment] = useState({ package_id:'', starts_on:new Date().toISOString().slice(0,10), renews_on:'', ends_on:'', batch_id:'', flexible_reason:'' });
  const [assignmentBatches, setAssignmentBatches] = useState<BatchesDashboard['batches']>([]);
  const [batchAssignment, setBatchAssignment] = useState({ batch_id:'', starts_on:new Date().toISOString().slice(0,10), reason:'' });
  const [activationPaymentChoice, setActivationPaymentChoice] = useState('');
  const [leadInvitation, setLeadInvitation] = useState(false);
  const [eraseConfirmation, setEraseConfirmation] = useState('');
  const [sortMode, setSortMode] = useState<'newest'|'oldest'|'renewal'|'attendance'>('newest');
  const [canAdminister, setCanAdminister] = useState(false);
  const [canManageBasics, setCanManageBasics] = useState(false);
  const [canFacilitate, setCanFacilitate] = useState(false);
  const [timeline, setTimeline] = useState<{notes:Array<{note_id:string;note:string;note_scope:string;created_at:string}>;communications:Array<{communication_id:string;message_type:string;channel:string;subject:string|null;message_summary:string;message_url:string|null;status:string|null;created_at:string}>;activity:Array<{activity_id:string;action:string;reason:string|null;created_at:string}>}|null>(null);
  const [noteValue, setNoteValue] = useState('');
  const [communicationValues, setCommunicationValues] = useState({ message_type:'follow_up',channel:'manual',subject:'',message_summary:'',message_url:'' });
  const [privateValues, setPrivateValues] = useState({ date_of_birth:'', guardian_name:'', guardian_contact:'' });
  const [pauseValues, setPauseValues] = useState({ pause_start:new Date().toISOString().slice(0,10), expected_resume:'', reason:'', internal_notes:'' });
  const [cancelValues, setCancelValues] = useState({ cancellation_date:new Date().toISOString().slice(0,10),reason:'',requested_by:'',effective_date:new Date().toISOString().slice(0,10) });
  const duplicateConfirmation = useRef(false);

  const load = useCallback(async (term = search) => {
    setLoading(true); setError('');
    try {
      const [result, permissionResult] = await Promise.all([listCanonicalParticipants(term), getParticipantPermissions()]);
      if (result.ok) {
        setPeople(result.data);
        setSelected(current => current ? result.data.find(person => person.participant_id === current.participant_id) ?? current : current);
      } else setError(result.message);
      if (permissionResult.ok) {
        setCanAdminister(permissionResult.data.canAdminister); setCanManageBasics(permissionResult.data.canManageBasics); setCanFacilitate(permissionResult.data.canFacilitate);
        if(permissionResult.data.canAdminister){const approvals=await getPendingClientSignupApprovals();if(approvals.ok){setSignupApprovals(approvals.data);setApprovalError('')}else setApprovalError(approvals.message)}else setSignupApprovals([]);
      }
    } catch { setError('Participant records could not be loaded. Please try again.'); }
    finally { setLoading(false); }
  }, [search]);
  useEffect(() => { const timer = window.setTimeout(() => { void load(search); }, 220); return () => window.clearTimeout(timer); }, [load, search]);

  const filtered = useMemo(() => people.filter(person =>
    (registrationFilter === 'all' || person.registration_status === registrationFilter) &&
    (membershipFilter === 'all' || (person.currentMembership?.status ?? 'none') === membershipFilter) &&
    (packageFilter === 'all' || person.currentMembership?.package_id === packageFilter) &&
    (batchFilter === 'all' || person.currentBatch?.batch_id === batchFilter) &&
    (facilitatorFilter === 'all' || person.currentBatch?.facilitator_user_id === facilitatorFilter) &&
    (paymentFilter === 'all' || person.paymentStatus === paymentFilter) &&
    (cashbackFilter === 'all' || person.cashbackStatus === cashbackFilter) &&
    (attendanceFilter === 'all' || (person.attendanceThisMonth !== null && (attendanceFilter === 'attended' ? person.attendanceThisMonth > 0 : person.attendanceThisMonth === 0))) &&
    (!joinedAfter || person.registration_date >= joinedAfter) && (!joinedBefore || person.registration_date <= joinedBefore) &&
    (!expiryBefore || Boolean(person.currentMembership?.ends_on && person.currentMembership.ends_on <= expiryBefore))
  ).sort((a,b) => sortMode==='newest' ? b.created_at.localeCompare(a.created_at) : sortMode==='oldest' ? a.created_at.localeCompare(b.created_at) : sortMode==='attendance' ? (b.attendanceThisMonth ?? -1)-(a.attendanceThisMonth ?? -1) : (a.currentMembership?.renews_on ?? a.currentMembership?.ends_on ?? '9999').localeCompare(b.currentMembership?.renews_on ?? b.currentMembership?.ends_on ?? '9999')), [people, registrationFilter, membershipFilter, packageFilter, batchFilter, facilitatorFilter, paymentFilter, cashbackFilter, attendanceFilter, joinedAfter, joinedBefore, expiryBefore, sortMode]);
  const packageOptions = useMemo(() => Array.from(new Map(people.filter(row=>row.currentMembership).map(row=>[row.currentMembership!.package_id,row.currentMembership!.package_name_snapshot])).entries()),[people]);
  const batchOptions = useMemo(() => Array.from(new Map(people.filter(row=>row.currentBatch).map(row=>[row.currentBatch!.batch_id,row.currentBatch!.name])).entries()),[people]);
  const facilitatorOptions = useMemo(() => Array.from(new Map(people.filter(row=>row.currentBatch?.facilitator_user_id).map(row=>[row.currentBatch!.facilitator_user_id!,row.currentBatch!.facilitator_name||'Facilitator'])).entries()),[people]);
  const show = (key: Column) => visible.includes(key);
  const openProfile = (person: ParticipantListItem, mode: View = 'profile') => {
    setSelected(person); setView(mode); setNotice(''); setTimeline(null);
    void getParticipantTimeline(person.participant_id).then(result=>{if(result.ok)setTimeline(result.data);});
    setValues({
      full_name:person.full_name,email:person.email ?? '',phone:person.phone ?? '',whatsapp_number:person.whatsapp_number ?? '',
      city:person.city ?? '',registration_date:person.registration_date,instrument_or_style:person.instrument_or_style ?? '',experience_level:person.experience_level ?? '',
      musical_goals:person.musical_goals ?? '',returning_after_break:person.returning_after_break ?? null,practice_requirements:person.practice_requirements ?? '',enquiry_details:person.enquiry_details ?? '',registration_source:person.registration_source ?? '',
    });
  };
  const close = () => { if (!busy) { setView(null); setPossibleDuplicates([]); } };
  const update = (key: keyof NewParticipant, value: string) => setValues(prev => ({ ...prev, [key]: value }));

  async function submitLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice('');
    const confirmDuplicate = duplicateConfirmation.current;
    duplicateConfirmation.current = false;
    try {
      const result = await createParticipantLead(values, confirmDuplicate, leadInvitation);
      if (!result.ok) {
        setNotice(result.message);
        if ('possibleDuplicates' in result) setPossibleDuplicates(result.possibleDuplicates as ParticipantListItem[]);
        return;
      }
      setNotice(`Lead created: ${result.data.participant.participant_code}${result.data.invitationMessage?` · ${result.data.invitationMessage}`:''}`); setView(null); setValues(baseForm); setLeadInvitation(false); setPossibleDuplicates([]); await load('');
    } catch { setNotice('The participant record could not be created.'); }
    finally { setBusy(false); }
  }

  async function saveParticipantDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      if (selected.auth_user_id && (values.email ?? '').trim().toLowerCase() !== (selected.email ?? '').toLowerCase()) {
        const emailResult = await updateMemberEmail(selected.auth_user_id, values.email ?? '');
        if (!emailResult.ok) { setNotice(emailResult.message); return; }
      }
      const result = await updateCanonicalParticipant({ ...values, participant_id: selected.participant_id });
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Participant profile saved.');
      setView('profile'); await load();
    } catch { setNotice('Participant details could not be saved.'); }
    finally { setBusy(false); }
  }

  async function submitPause(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected?.currentMembership) return;
    setBusy(true); setNotice('');
    try {
      const result = await pauseParticipantMembership({ membership_id:selected.currentMembership.membership_id,pause_start:pauseValues.pause_start,expected_resume:pauseValues.expected_resume||undefined,reason:pauseValues.reason,internal_notes:pauseValues.internal_notes });
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Pause approval recorded. No refund or billing adjustment was created.'); setView('profile'); await load();
    } catch { setNotice('Membership pause could not be saved.'); }
    finally { setBusy(false); }
  }

  async function resumeMembership(person: ParticipantListItem) {
    if (!person.currentMembership || !window.confirm('Record an explicit resume action for this paused membership?')) return;
    setBusy(true); setNotice('');
    try {
      const result = await resumeParticipantMembership(person.currentMembership.membership_id);
      setNotice(result.ok ? result.data.active?'Membership resumed.':'Resume recorded, but the membership end date has passed; create a renewal instead.' : result.message);
      await load();
    } catch { setNotice('Membership could not be resumed.'); }
    finally { setBusy(false); }
  }

  async function submitCancellation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected?.currentMembership) return;
    if (!window.confirm('Record this cancellation? Future eligibility will stop on the effective date; history remains.')) return;
    setBusy(true); setNotice('');
    try {
      const result = await cancelParticipantMembership({ membership_id:selected.currentMembership.membership_id,...cancelValues });
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Cancellation recorded. Any refund or balance must be handled separately in Payments.'); setView('profile'); await load();
    } catch { setNotice('Cancellation could not be recorded.'); }
    finally { setBusy(false); }
  }

  async function submitNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await addParticipantNote(selected.participant_id,noteValue,canFacilitate&&!canManageBasics?'facilitator':'internal');
      if (!result.ok) { setNotice(result.message); return; }
      setNoteValue(''); setView('profile');
      const history=await getParticipantTimeline(selected.participant_id); if(history.ok)setTimeline(history.data);
    } catch { setNotice('Note could not be saved.'); }
    finally { setBusy(false); }
  }

  async function submitCommunication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await logParticipantCommunication({participant_id:selected.participant_id,...communicationValues});
      if (!result.ok) { setNotice(result.message); return; }
      setCommunicationValues({message_type:'follow_up',channel:'manual',subject:'',message_summary:'',message_url:''});setView('profile');
      const history=await getParticipantTimeline(selected.participant_id);if(history.ok)setTimeline(history.data);
    } catch { setNotice('Communication log could not be saved.'); }
    finally { setBusy(false); }
  }

  async function openPrivateDetails(person: ParticipantListItem) {
    setSelected(person); setView('private'); setBusy(true); setNotice('');
    try {
      const result = await getParticipantPrivateDetails(person.participant_id);
      if (!result.ok) { setNotice(result.message); return; }
      setPrivateValues({ date_of_birth:result.data.date_of_birth??'',guardian_name:result.data.guardian_name??'',guardian_contact:result.data.guardian_contact??'' });
    } catch { setNotice('Protected details could not be loaded.'); }
    finally { setBusy(false); }
  }

  async function savePrivateDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await saveParticipantPrivateDetails(selected.participant_id,privateValues);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Protected details saved.'); setView('profile');
    } catch { setNotice('Protected details could not be saved.'); }
    finally { setBusy(false); }
  }

  async function openEnrollment(person: ParticipantListItem) {
    setSelected(person); setView('enrol'); setNotice(''); setBusy(true);
    try {
      const result = await getEnrollmentOptions();
      if (!result.ok) { setNotice(result.message); return; }
      setPackages(result.data.packages); setBatches(result.data.batches);
      setEnrollment({ package_id:'', starts_on:new Date().toISOString().slice(0,10), renews_on:'', ends_on:'', batch_id:'', flexible_reason:'' });
    } catch { setNotice('Enrollment options could not be loaded.'); }
    finally { setBusy(false); }
  }

  async function openBatchAssignment(person: ParticipantListItem) {
    setSelected(person); setView('batch_assign'); setNotice(''); setBusy(true);
    try {
      const result = await getBatches();
      if (!result.ok) { setNotice(result.message); return; }
      setAssignmentBatches(result.data.batches.filter(batch => batch.lifecycle_status === 'active'));
      setBatchAssignment({ batch_id:'', starts_on:new Date().toISOString().slice(0,10), reason:'' });
    } catch { setNotice('Current batches could not be loaded.'); }
    finally { setBusy(false); }
  }

  async function saveBatchAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || !selected.currentMembership || !batchAssignment.batch_id) return;
    setBusy(true); setNotice('');
    try {
      const result = selected.currentBatch
        ? await transferParticipant(selected.participant_id, batchAssignment.batch_id, batchAssignment.starts_on, batchAssignment.reason)
        : await assignParticipant(batchAssignment.batch_id, selected.participant_id, selected.currentMembership.membership_id, batchAssignment.starts_on, batchAssignment.reason);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice(selected.currentBatch ? 'Batch transfer recorded in the current batch system.' : 'Participant assigned in the current batch system.');
      setView('profile'); await load();
    } catch { setNotice('Batch assignment could not be saved.'); }
    finally { setBusy(false); }
  }

  async function saveActivationRequirement() {
    const selectedPackage=packages.find(item=>item.package_id===enrollment.package_id);
    if(!selectedPackage||!activationPaymentChoice||!window.confirm(`Confirm for ${selectedPackage.name}: payment ${activationPaymentChoice==='required'?'is required':'is not required'} before Active status? This becomes the configured package activation rule.`))return;
    setBusy(true);setNotice('');
    try{
      const result=await configurePackageActivationPayment(selectedPackage.package_id,activationPaymentChoice==='required');
      if(!result.ok){setNotice(result.message);return;}
      const options=await getEnrollmentOptions();if(options.ok)setPackages(options.data.packages);
      setNotice('Package activation requirement saved for future enrollment checks.');
    }catch{setNotice('Package requirement could not be saved.');}
    finally{setBusy(false);}
  }

  async function saveEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    setBusy(true); setNotice('');
    try {
      const result = await prepareParticipantEnrollment({ participant_id:selected.participant_id, package_id:enrollment.package_id, starts_on:enrollment.starts_on, renews_on:enrollment.renews_on||undefined, ends_on:enrollment.ends_on||undefined, batch_id:enrollment.batch_id || undefined, flexible_arrangement_reason:enrollment.flexible_reason || undefined });
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Membership and enrollment records created. The participant remains in Onboarding until onboarding and activation checks are complete.');
      setView('profile'); await load();
    } catch { setNotice('Enrollment could not be saved.'); }
    finally { setBusy(false); }
  }

  async function eraseParticipant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected) return;
    if (!window.confirm(`PERMANENTLY delete ${selected.full_name} (${selected.participant_code}), their login, personal profile, attendance, memberships, batch history, notes, payment/cashback records and private payment proofs? This cannot be undone.`)) return;
    setBusy(true); setNotice('');
    try {
      const result=await deleteParticipantCompletely(selected.participant_id,eraseConfirmation);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Participant and linked records were permanently deleted.'); setSelected(null); setView(null); setEraseConfirmation(''); await load();
    } catch { setNotice('Participant deletion could not be completed.'); }
    finally { setBusy(false); }
  }

  async function invite(person: ParticipantListItem) {
    setBusy(true); setNotice('');
    try {
      const result = await inviteExistingParticipant(person.participant_id);
      setNotice(result.ok ? `Account invitation sent to ${result.data.email}.` : result.message);
      if (result.ok) await load();
    } catch { setNotice('The account invitation could not be sent.'); }
    finally { setBusy(false); }
  }

  async function activate(person: ParticipantListItem) {
    setBusy(true); setNotice('');
    try {
      const result = await completeParticipantOnboarding(person.participant_id);
      setNotice(result.ok ? result.data.message : result.message);
      await load();
    } catch { setNotice('Onboarding could not be completed.'); }
    finally { setBusy(false); }
  }

  async function archive(person: ParticipantListItem) {
    const reason = window.prompt('Reason for archiving this participant. Historical records will be retained:');
    if (!reason?.trim()) return;
    if (!window.confirm(`Archive ${person.full_name || person.participant_code}? This preserves their history and prevents future active participation.`)) return;
    setBusy(true); setNotice('');
    try {
      const result = await setParticipantAdministrativeStatus(person.participant_id, 'archived', reason);
      setNotice(result.ok ? 'Participant archived; history retained.' : result.message);
      await load(); if (selected?.participant_id === person.participant_id) setView(null);
    } catch { setNotice('Participant could not be archived.'); }
    finally { setBusy(false); }
  }

  async function deleteLoginAccount(person:ParticipantListItem) {
    if (!canAdminister || !person.auth_user_id) return;
    const label=person.full_name||person.participant_code;
    if (!window.confirm(`Permanently delete the login account for ${label}? This removes their sign-in and anonymizes their profile, but retains the participant record and all membership, attendance, and financial history. This cannot be undone.`)) return;
    setBusy(true);setNotice('');
    try {
      const result=await deleteParticipantLoginAccount(person.participant_id);
      if (!result.ok) { setNotice(result.message); return; }
      setNotice('Login account deleted. The participant record and its history were retained.');
      setView(null);setSelected(null);await load();
    } catch { setNotice('The linked login account could not be deleted.'); }
    finally { setBusy(false); }
  }

  async function handleSignupReview(request:ClientSignupApproval,decision:'approve'|'reject') {
    if(!window.confirm(`${decision==='approve'?'Approve':'Reject'} the member account request for ${request.full_name} (${request.email})?`))return;
    const note=decision==='reject'?window.prompt('Optional note for the team record:')??'':'';
    setBusy(true);setNotice('');
    try{const result=await reviewClientSignupApproval(request.request_id,decision,note);if(!result.ok){setNotice(result.message);return}setNotice(decision==='approve'?'Account approved. The client can now sign in to the member portal.':'Account request rejected.');await load()}
    catch{setNotice('Signup request could not be reviewed.')}finally{setBusy(false)}
  }

  const goTo = (section: string, person: ParticipantListItem) => router.push(`/manage/${section}?participant_id=${encodeURIComponent(person.participant_id)}&participant_code=${encodeURIComponent(person.participant_code)}`);

  return <section className="members-manager participant-console" aria-label="Participant management">
    <div className="members-toolbar">
      <label className="manage-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, email, phone, or participant code" aria-label="Search participants" /></label>
      <select className="participant-filter" value={registrationFilter} onChange={event => setRegistrationFilter(event.target.value)} aria-label="Filter registration status">
        <option value="all">All registration states</option><option value="lead">Lead</option><option value="onboarding">Onboarding</option><option value="active">Active</option><option value="archived">Archived</option>
      </select>
      <select className="participant-filter" value={membershipFilter} onChange={event => setMembershipFilter(event.target.value)} aria-label="Filter membership status">
        <option value="all">All membership states</option><option value="active">Active</option><option value="paused">Paused</option><option value="expired">Expired</option><option value="cancelled">Cancelled</option><option value="none">No membership</option>
      </select>
      <span className="members-count">{filtered.length} participants</span>
      <select className="participant-filter" value={sortMode} onChange={event => setSortMode(event.target.value as typeof sortMode)} aria-label="Sort participants"><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="renewal">Upcoming renewals</option><option value="attendance">Attendance this month</option></select>
      <button type="button" className="manage-outline" onClick={() => setShowColumns(value => !value)}><Columns3 size={15}/> Columns</button>
      {canManageBasics&&<button type="button" className="manage-primary" onClick={() => { setValues(baseForm); setLeadInvitation(false); setView('lead'); setNotice(''); }}><Plus size={16}/> Add participant</button>}
    </div>
    {canAdminister&&<section className="card section-card signup-approval-panel"><div className="card-top"><div><div className="section-kicker">ACCOUNT APPROVAL</div><h2>New member requests <span className="signup-approval-count">{signupApprovals.length}</span></h2><p className="body-copy">Approved clients receive member-portal access. Email verification is required before approval.</p></div><button className="manage-outline" type="button" onClick={()=>void load()} disabled={busy}><RefreshCw size={14}/> Refresh</button></div>{approvalError&&<p className="login-message" role="alert">{approvalError}</p>}{signupApprovals.length?signupApprovals.map(request=><article className="signup-approval-row" key={request.request_id}><div><strong>{request.full_name}</strong><span>{request.email}</span><small>Requested {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(request.requested_at))}</small></div><div><button className="manage-primary" type="button" disabled={busy} onClick={()=>void handleSignupReview(request,'approve')}>Approve</button><button className="manage-outline danger-outline" type="button" disabled={busy} onClick={()=>void handleSignupReview(request,'reject')}>Reject</button></div></article>):<p className="sessions-empty">No pending client account requests.</p>}</section>}
    <details className="participant-extra-filters"><summary>More filters</summary><div className="participant-filter-grid">
      <label>Package<select className="participant-filter" value={packageFilter} onChange={event=>setPackageFilter(event.target.value)}><option value="all">All packages</option>{packageOptions.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
      <label>Batch<select className="participant-filter" value={batchFilter} onChange={event=>setBatchFilter(event.target.value)}><option value="all">All batches</option>{batchOptions.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
      <label>Facilitator<select className="participant-filter" value={facilitatorFilter} onChange={event=>setFacilitatorFilter(event.target.value)}><option value="all">All facilitators</option>{facilitatorOptions.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
      <label>Payment status<select className="participant-filter" value={paymentFilter} onChange={event=>setPaymentFilter(event.target.value)}><option value="all">All payment statuses</option>{['No invoice','Due','Partially paid','Paid','Overdue'].map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Cashback status<select className="participant-filter" value={cashbackFilter} onChange={event=>setCashbackFilter(event.target.value)}><option value="all">All cashback statuses</option>{['No calculation','Pending review','Review only'].map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Attendance this month<select className="participant-filter" value={attendanceFilter} onChange={event=>setAttendanceFilter(event.target.value)}><option value="all">Any attendance</option><option value="attended">Has verified attendance</option><option value="none">No verified attendance</option></select></label>
      <label>Joined from<input type="date" value={joinedAfter} onChange={event=>setJoinedAfter(event.target.value)}/></label><label>Joined to<input type="date" value={joinedBefore} onChange={event=>setJoinedBefore(event.target.value)}/></label><label>Subscription expires by<input type="date" value={expiryBefore} onChange={event=>setExpiryBefore(event.target.value)}/></label>
    </div></details>
    {showColumns && <div className="participant-columns" aria-label="Choose table columns">{columns.map(([key,label])=><label key={key}><input type="checkbox" checked={show(key)} onChange={event => setVisible(prev => event.target.checked ? [...prev,key] : prev.filter(item=>item!==key))}/>{label}</label>)}</div>}
    {error ? <div className="members-state" role="alert"><h2>Participants couldn’t be loaded</h2><p>{error}</p><button className="manage-outline" onClick={() => void load()}><RefreshCw size={15}/> Try again</button></div>
      : loading ? <div className="members-state" aria-live="polite"><div className="state-skeleton"/><p>Loading participants…</p></div>
      : filtered.length ? <div className="participant-table-scroll"><table className="participant-table"><thead><tr><th>Participant</th>{columns.filter(([key])=>show(key)).map(([key,label])=><th key={key}>{label}</th>)}<th>Actions</th></tr></thead><tbody>{filtered.map(person=><tr key={person.participant_id}>
        <td><button className="participant-name-link" onClick={()=>openProfile(person)}><strong>{person.full_name || 'Name not set'}</strong><small>{person.participant_code}</small></button></td>
        {show('participant_code')&&<td><code>{person.participant_code}</code></td>}{show('email')&&<td>{person.email || '—'}</td>}{show('phone')&&<td>{person.phone || '—'}</td>}
        {show('package')&&<td>{person.currentMembership?.package_name_snapshot || '—'}</td>}{show('batch')&&<td>{person.currentBatch?.name || '—'}</td>}
        {show('facilitator')&&<td>{person.currentBatch?.facilitator_name || '—'}</td>}
        {show('membership')&&<td><span className={`participant-status status-${person.currentMembership?.status ?? 'none'}`}>{person.currentMembership?.status ?? 'Not enrolled'}</span></td>}
        {show('membership_start')&&<td>{person.currentMembership?.starts_on||'—'}</td>}{show('membership_end')&&<td>{person.currentMembership?.renews_on||person.currentMembership?.ends_on||'—'}</td>}
        {show('attendance')&&<td>{person.attendanceThisMonth===null?'Restricted':person.attendanceThisMonth}</td>}{show('cashback')&&<td>{person.cashbackStatus??'Restricted'}</td>}{show('payment')&&<td>{person.paymentStatus??'Restricted'}</td>}
        {show('joined')&&<td>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium'}).format(new Date(person.registration_date))}</td>}
        <td><div className="participant-row-actions"><button title="View profile" aria-label={`View ${person.full_name}`} onClick={()=>openProfile(person)}><ExternalLink size={15}/></button>{canManageBasics&&<button title="Edit details" aria-label={`Edit ${person.full_name}`} onClick={()=>openProfile(person,'edit')}><Pencil size={15}/></button>}</div></td>
      </tr>)}</tbody></table></div>
      : <div className="members-state"><div className="members-empty-icon"><Plus size={20}/></div><h2>{search || registrationFilter!=='all' ? 'No matching participants' : 'No participants yet'}</h2><p>{search || registrationFilter!=='all' ? 'Change the search or filters to see other records.' : 'Create a Lead record first. An authentication account is only linked later during onboarding.'}</p>{!search&&canManageBasics&&<button className="manage-primary" onClick={()=>{setValues(baseForm);setLeadInvitation(false);setView('lead');}}><Plus size={15}/> Add participant</button>}</div>}
    {notice && !view && <p className="members-notice" role="status">{notice}<button aria-label="Dismiss" onClick={()=>setNotice('')}><X size={14}/></button></p>}

    {view && <div className="dialog-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)close();}}><section className="manage-dialog participant-dialog" role="dialog" aria-modal="true" aria-labelledby="participant-dialog-title">
      <div className="dialog-head"><div><span className="section-kicker">PARTICIPANT MANAGEMENT</span><h2 id="participant-dialog-title">{view==='lead'?'Add participant lead':view==='enrol'?'Set up membership':view==='edit'?'Edit participant':view==='private'?'Protected personal details':view==='pause'?'Pause membership':view==='cancel'?'Cancel membership':'Participant profile'}</h2></div><button className="dialog-close" onClick={close} aria-label="Close"><X size={19}/></button></div>
      {view==='lead' && <><p>Create a canonical participant record now. Account invitation can happen later; fields not required by policy remain optional.</p><form className="manage-form participant-form" onSubmit={event=>void submitLead(event)}>
        <label>Full name<input required maxLength={120} value={values.full_name} onChange={event=>update('full_name',event.target.value)}/></label>
        <label>Email address<input type="email" maxLength={254} value={values.email??''} onChange={event=>update('email',event.target.value)}/></label><label className="lead-invite-option"><input type="checkbox" checked={leadInvitation} onChange={event=>setLeadInvitation(event.target.checked)}/> Send account invitation by email after creating this lead</label>
        <label>Phone<input type="tel" maxLength={60} value={values.phone??''} onChange={event=>update('phone',event.target.value)}/></label>
        <label>WhatsApp number<input type="tel" maxLength={60} value={values.whatsapp_number??''} onChange={event=>update('whatsapp_number',event.target.value)}/></label>
        <label>City<input maxLength={120} value={values.city??''} onChange={event=>update('city',event.target.value)}/></label>
        <label>Registration date<input type="date" value={values.registration_date??''} onChange={event=>update('registration_date',event.target.value)}/></label>
        <label>Instrument or musical style<input maxLength={300} value={values.instrument_or_style??''} onChange={event=>update('instrument_or_style',event.target.value)}/></label>
        <label>Experience level<input maxLength={120} placeholder="Beginner / Intermediate / Advanced" value={values.experience_level??''} onChange={event=>update('experience_level',event.target.value)}/></label>
        <label>Musical goals<textarea maxLength={1000} value={values.musical_goals??''} onChange={event=>update('musical_goals',event.target.value)}/></label>
        <label>Practice requirements<textarea maxLength={1000} value={values.practice_requirements??''} onChange={event=>update('practice_requirements',event.target.value)}/></label>
        <label>Enquiry details<textarea maxLength={1000} value={values.enquiry_details??''} onChange={event=>update('enquiry_details',event.target.value)}/></label>
        <label>Registration source<input maxLength={120} value={values.registration_source??''} onChange={event=>update('registration_source',event.target.value)}/></label>
        {possibleDuplicates.length>0&&<div className="dialog-info"><strong>Possible duplicate match</strong><ul>{possibleDuplicates.map(match=><li key={match.participant_id}>{match.full_name} · {match.participant_code} · {match.email||match.phone||'contact match'}</li>)}</ul><p>A shared phone number alone does not mean these records are the same person.</p></div>}
        {notice&&<p className="login-message" role="alert">{notice}</p>}
        <div className="dialog-actions"><button type="button" className="manage-outline" onClick={close} disabled={busy}>Cancel</button>{possibleDuplicates.length>0&&<button type="button" className="manage-outline" disabled={busy} onClick={event=>{duplicateConfirmation.current=true;event.currentTarget.form?.requestSubmit();}}>Create separate record anyway</button>}<button className="manage-primary" type="submit" disabled={busy}>{busy?'Saving…':leadInvitation?'Create lead and send invitation':'Create Lead'}</button></div>
      </form></>}
      {(view==='profile'||view==='edit')&&selected&&<>
        {view==='profile'&&notice&&<p className="login-message" role="status" aria-live="polite">{notice}</p>}
        <div className="participant-profile-summary"><strong>{selected.full_name}</strong><code>{selected.participant_code}</code><span className={`participant-status status-${selected.registration_status}`}>Registration · {selected.registration_status}</span><span className={`participant-status ${selected.auth_user_id?'status-active':'status-inactive'}`}>Login · {selected.auth_user_id?'Linked':'Not linked'}</span><span>{selected.email||selected.phone||'No contact information'}</span></div>
        {view==='edit'?<form className="manage-form participant-form" onSubmit={event=>void saveParticipantDetails(event)}>
          <label>Full name<input required value={values.full_name} onChange={event=>update('full_name',event.target.value)}/></label><label>Email<input type="email" value={values.email??''} onChange={event=>update('email',event.target.value)}/></label><label>Phone<input value={values.phone??''} onChange={event=>update('phone',event.target.value)}/></label><label>WhatsApp<input value={values.whatsapp_number??''} onChange={event=>update('whatsapp_number',event.target.value)}/></label><label>City<input value={values.city??''} onChange={event=>update('city',event.target.value)}/></label><label>Instrument/style<input value={values.instrument_or_style??''} onChange={event=>update('instrument_or_style',event.target.value)}/></label><label>Experience<input value={values.experience_level??''} onChange={event=>update('experience_level',event.target.value)}/></label><label>Musical goals<textarea value={values.musical_goals??''} onChange={event=>update('musical_goals',event.target.value)}/></label><label>Returning after a break<select value={values.returning_after_break===null?'':String(values.returning_after_break)} onChange={event=>setValues(prev=>({...prev,returning_after_break:event.target.value===''?null:event.target.value==='true'}))}><option value="">Not specified</option><option value="true">Yes</option><option value="false">No</option></select></label><label>Practice requirements<textarea value={values.practice_requirements??''} onChange={event=>update('practice_requirements',event.target.value)}/></label><label>Enquiry details<textarea value={values.enquiry_details??''} onChange={event=>update('enquiry_details',event.target.value)}/></label>
          {notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')}>Cancel</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Save details'}</button></div>
        </form>:<>
          <div className="participant-profile-grid"><p><small>Registration date</small><strong>{selected.registration_date}</strong></p><p><small>Package</small><strong>{selected.currentMembership?.package_name_snapshot||'Not assigned'}</strong></p><p><small>Membership status</small><strong>{selected.currentMembership?.status||'Not enrolled'}</strong></p><p><small>Batch</small><strong>{selected.currentBatch?.name||'Not assigned'}</strong></p><p><small>Membership starts</small><strong>{selected.currentMembership?.starts_on||'—'}</strong></p><p><small>Renewal / end</small><strong>{selected.currentMembership?.renews_on||selected.currentMembership?.ends_on||'—'}</strong></p><p><small>Account</small><strong>{selected.auth_user_id?'Linked':'Not linked'}</strong></p><p><small>Instrument / style</small><strong>{selected.instrument_or_style||'—'}</strong></p></div>
          <section className="participant-history"><h3>Internal notes</h3>{timeline?.notes.length?timeline.notes.map(item=><article key={item.note_id}><p>{item.note}</p><small>{item.note_scope==='facilitator'?'Facilitator note':'Internal'} · {new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(item.created_at))}</small></article>):<p>No notes recorded.</p>}<h3>Communication log</h3>{timeline?.communications.length?timeline.communications.map(item=><article key={item.communication_id}><strong>{item.message_type} · {item.channel}</strong>{item.subject&&<span>{item.subject}</span>}<p>{item.message_summary}</p><small>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(item.created_at))}{item.status?` · ${item.status}`:''}</small></article>):<p>No communication records.</p>}<h3>Recent activity</h3>{timeline?.activity.length?timeline.activity.map(item=><article key={item.activity_id}><strong>{item.action.replaceAll('_',' ')}</strong>{item.reason&&<p>{item.reason}</p>}<small>{new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(item.created_at))}</small></article>):<p>No activity entries.</p>}</section>
          <div className="participant-profile-actions">{canAdminister&&<><button className="manage-outline" onClick={()=>openEnrollment(selected)} disabled={busy}>Assign package</button>{selected.currentMembership?.status==='active'&&<button className="manage-outline" onClick={()=>void openBatchAssignment(selected)} disabled={busy}>Assign batch</button>}{selected.currentMembership?.status==='active'&&<button className="manage-outline" onClick={()=>{setPauseValues({pause_start:new Date().toISOString().slice(0,10),expected_resume:'',reason:'',internal_notes:''});setView('pause');}}>Pause membership</button>}{selected.currentMembership?.status==='paused'&&<button className="manage-outline" onClick={()=>void resumeMembership(selected)} disabled={busy}>Resume membership</button>}{['active','paused'].includes(selected.currentMembership?.status??'')&&<button className="manage-outline danger-outline" onClick={()=>{setCancelValues({cancellation_date:new Date().toISOString().slice(0,10),reason:'',requested_by:'',effective_date:new Date().toISOString().slice(0,10)});setView('cancel');}}>Cancel membership</button>}<button className="manage-outline" onClick={()=>void openPrivateDetails(selected)} disabled={busy}>Protected personal details</button>{!selected.auth_user_id&&selected.registration_status==='onboarding'&&<button className="manage-outline" onClick={()=>void invite(selected)} disabled={busy}><Mail size={14}/> Invite to account</button>}{selected.auth_user_id&&<button className="manage-outline danger-outline" onClick={()=>void deleteLoginAccount(selected)} disabled={busy}><Trash2 size={14}/> Delete login account only</button>}<button className="manage-outline danger-outline" onClick={()=>{setEraseConfirmation('');setNotice('');setView('erase');}} disabled={busy}><Trash2 size={14}/> Permanently delete participant and all data</button>{selected.registration_status==='onboarding'&&<button className="manage-outline" onClick={()=>void activate(selected)} disabled={busy}>Complete onboarding / activate</button>}{selected.registration_status!=='archived'&&<button className="manage-outline danger-outline" onClick={()=>void archive(selected)} disabled={busy}><Archive size={14}/> Archive</button>}</>}{(canManageBasics||canFacilitate)&&<button className="manage-outline" onClick={()=>{setNoteValue('');setView('note');}}>Add internal note</button>}{canManageBasics&&<button className="manage-outline" onClick={()=>{setCommunicationValues({message_type:'follow_up',channel:'manual',subject:'',message_summary:'',message_url:''});setView('message');}}>Log communication</button>}
            <button className="manage-outline" onClick={()=>goTo('attendance',selected)}>Attendance</button><button className="manage-outline" onClick={()=>goTo('payments',selected)}>Payments</button><button className="manage-outline" onClick={()=>goTo('cashback',selected)}>Cashback</button><button className="manage-outline" onClick={()=>goTo('batches',selected)}>Batch</button><button className="manage-outline" onClick={()=>goTo('sessions',selected)}>Sessions</button></div>
        </>}
      </>}
      {view==='note'&&selected&&<><p>Notes are staff-only and never included in participant-facing profile data. Facilitator notes are limited to assigned participants.</p><form className="manage-form" onSubmit={event=>void submitNote(event)}><label>Internal note<textarea required maxLength={3000} value={noteValue} onChange={event=>setNoteValue(event.target.value)}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Back</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Save note'}</button></div></form></>}
      {view==='message'&&selected&&<><p>This records a manual communication entry only. No WhatsApp or email message will be sent.</p><form className="manage-form" onSubmit={event=>void submitCommunication(event)}><label>Message type<input required maxLength={100} value={communicationValues.message_type} onChange={event=>setCommunicationValues(prev=>({...prev,message_type:event.target.value}))}/></label><label>Channel<input required maxLength={80} value={communicationValues.channel} onChange={event=>setCommunicationValues(prev=>({...prev,channel:event.target.value}))}/></label><label>Subject (optional)<input maxLength={200} value={communicationValues.subject} onChange={event=>setCommunicationValues(prev=>({...prev,subject:event.target.value}))}/></label><label>Summary<textarea required maxLength={3000} value={communicationValues.message_summary} onChange={event=>setCommunicationValues(prev=>({...prev,message_summary:event.target.value}))}/></label><label>Message or document link (HTTPS)<input type="url" value={communicationValues.message_url} onChange={event=>setCommunicationValues(prev=>({...prev,message_url:event.target.value}))}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Back</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Save communication log'}</button></div></form></>}
      {view==='private'&&selected&&<><p>These protected fields are visible only to administrators and the participant. They are not included in Community/Growth or facilitator participant views.</p><form className="manage-form" onSubmit={event=>void savePrivateDetails(event)}><label>Date of birth (optional)<input type="date" value={privateValues.date_of_birth} onChange={event=>setPrivateValues(prev=>({...prev,date_of_birth:event.target.value}))}/></label><label>Parent/guardian name (optional)<input maxLength={120} value={privateValues.guardian_name} onChange={event=>setPrivateValues(prev=>({...prev,guardian_name:event.target.value}))}/></label><label>Parent/guardian contact (optional)<input maxLength={60} value={privateValues.guardian_contact} onChange={event=>setPrivateValues(prev=>({...prev,guardian_contact:event.target.value}))}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Back</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Save protected details'}</button></div></form></>}
      {view==='pause'&&selected?.currentMembership&&<><p>Pauses require administrator approval and a reason. An unknown return date is allowed; no billing change or refund is performed.</p><form className="manage-form" onSubmit={event=>void submitPause(event)}><label>Pause start date<input type="date" required value={pauseValues.pause_start} onChange={event=>setPauseValues(prev=>({...prev,pause_start:event.target.value}))}/></label><label>Expected resume date (optional)<input type="date" value={pauseValues.expected_resume} onChange={event=>setPauseValues(prev=>({...prev,expected_resume:event.target.value}))}/></label><label>Reason<textarea required value={pauseValues.reason} onChange={event=>setPauseValues(prev=>({...prev,reason:event.target.value}))}/></label><label>Internal notes<textarea value={pauseValues.internal_notes} onChange={event=>setPauseValues(prev=>({...prev,internal_notes:event.target.value}))}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Cancel</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Approve pause'}</button></div></form></>}
      {view==='cancel'&&selected?.currentMembership&&<><p>Cancellation is deliberate and reasoned; it does not issue a refund or erase past records.</p><form className="manage-form" onSubmit={event=>void submitCancellation(event)}><label>Cancellation date<input type="date" required value={cancelValues.cancellation_date} onChange={event=>setCancelValues(prev=>({...prev,cancellation_date:event.target.value}))}/></label><label>Requested by<input required maxLength={160} value={cancelValues.requested_by} onChange={event=>setCancelValues(prev=>({...prev,requested_by:event.target.value}))}/></label><label>Reason<textarea required value={cancelValues.reason} onChange={event=>setCancelValues(prev=>({...prev,reason:event.target.value}))}/></label><label>Effective date<input type="date" required value={cancelValues.effective_date} onChange={event=>setCancelValues(prev=>({...prev,effective_date:event.target.value}))}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Cancel</button><button type="submit" className="manage-primary" disabled={busy}>{busy?'Saving…':'Record cancellation'}</button></div></form></>}
      {view==='erase'&&selected&&<><div className="dialog-info danger-outline"><strong>Permanent deletion — cannot be undone</strong><p>This removes the participant profile and all database records linked through foreign keys, including membership, batch assignment, sessions/attendance, notes, finance/cashback history, and the linked member login. Private payment-proof files in Supabase Storage are also removed.</p><p>Shared batches, sessions, packages, and records belonging to other participants are not deleted. Type the participant ID exactly to confirm.</p></div><form className="manage-form" onSubmit={event=>void eraseParticipant(event)}><label>Participant ID<input required autoComplete="off" value={eraseConfirmation} onChange={event=>setEraseConfirmation(event.target.value)} placeholder={selected.participant_code}/></label>{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Cancel</button><button type="submit" className="manage-primary danger-outline" disabled={busy||eraseConfirmation!==selected.participant_code}>{busy?'Deleting…':'Permanently delete all data'}</button></div></form></>}
      {view==='batch_assign'&&selected&&selected.currentMembership&&<><p>{selected.currentBatch?`Transfer ${selected.full_name} from ${selected.currentBatch.name} to another active batch. This records an effective-dated transfer and preserves prior sessions and attendance.`:`Assign ${selected.full_name} using their existing active membership. This uses the same effective-dated batch assignment workflow as the Batches console.`}</p><form className="manage-form" onSubmit={event=>void saveBatchAssignment(event)}><label>Destination batch<select required value={batchAssignment.batch_id} onChange={event=>setBatchAssignment(prev=>({...prev,batch_id:event.target.value}))}><option value="">Choose an active batch</option>{assignmentBatches.filter(batch=>batch.batch_id!==selected.currentBatch?.batch_id&&(selected.currentBatch||batch.participant_count<batch.maximum_capacity)).map(batch=><option value={batch.batch_id} key={batch.batch_id}>{batch.name} · {batch.participant_count}/{batch.maximum_capacity} participants</option>)}</select></label><label>Effective date<input type="date" required value={batchAssignment.starts_on} onChange={event=>setBatchAssignment(prev=>({...prev,starts_on:event.target.value}))}/></label>{selected.currentBatch&&<label>Transfer reason<textarea required value={batchAssignment.reason} onChange={event=>setBatchAssignment(prev=>({...prev,reason:event.target.value}))}/></label>}{notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Back</button><button type="submit" className="manage-primary" disabled={busy||!batchAssignment.batch_id}>{busy?'Saving…':selected.currentBatch?'Record transfer':'Assign batch'}</button></div></form></>}
      {view==='enrol'&&selected&&<><p>Creates a historical membership record and a draft proforma invoice where the configured package price is nonzero. Participant remains in Onboarding until activation checks pass.</p><form className="manage-form" onSubmit={event=>void saveEnrollment(event)}>
        <label>Package<select required value={enrollment.package_id} onChange={event=>{setEnrollment(prev=>({...prev,package_id:event.target.value}));setActivationPaymentChoice('');}}><option value="">Choose package</option>{packages.map(pkg=><option value={pkg.package_id} key={pkg.package_id}>{pkg.name} · ₹{(pkg.monthly_fee_paise/100).toLocaleString('en-IN')}/month{pkg.activation_requirement_configured?'':' · activation rules not configured'}</option>)}</select></label>
        {packages.find(pkg=>pkg.package_id===enrollment.package_id&&!pkg.activation_requirement_configured)&&<div className="dialog-info"><strong>Payment activation requirement needs a team decision.</strong><p>Choose whether this package requires a confirmed payment before the participant can become Active. No default is assumed.</p><label>Payment requirement<select required value={activationPaymentChoice} onChange={event=>setActivationPaymentChoice(event.target.value)}><option value="">Choose an explicit requirement</option><option value="required">Payment required before Active</option><option value="not_required">Payment not required before Active</option></select></label><button type="button" className="manage-outline" onClick={()=>void saveActivationRequirement()} disabled={busy||!activationPaymentChoice}>{busy?'Saving…':'Save package requirement'}</button></div>}
        <label>Membership start date<input type="date" required value={enrollment.starts_on} onChange={event=>setEnrollment(prev=>({...prev,starts_on:event.target.value}))}/></label>
        <label>Renewal date (optional)<input type="date" min={enrollment.starts_on} value={enrollment.renews_on} onChange={event=>setEnrollment(prev=>({...prev,renews_on:event.target.value}))}/></label><label>End date (optional)<input type="date" min={enrollment.starts_on} value={enrollment.ends_on} onChange={event=>setEnrollment(prev=>({...prev,ends_on:event.target.value}))}/></label>
        <label>Batch<select value={enrollment.batch_id} onChange={event=>setEnrollment(prev=>({...prev,batch_id:event.target.value}))}><option value="">No batch (approved flexible arrangement)</option>{batches.map(batch=><option value={batch.batch_id} key={batch.batch_id}>{batch.name}{batch.capacity?` · capacity ${batch.capacity}`:''}</option>)}</select></label>
        {!enrollment.batch_id&&<label>Flexible arrangement reason<textarea required value={enrollment.flexible_reason} onChange={event=>setEnrollment(prev=>({...prev,flexible_reason:event.target.value}))}/></label>}
        {notice&&<p className="login-message" role="alert">{notice}</p>}<div className="dialog-actions"><button type="button" className="manage-outline" onClick={()=>setView('profile')} disabled={busy}>Back</button><button type="submit" className="manage-primary" disabled={busy||!enrollment.package_id||!packages.find(pkg=>pkg.package_id===enrollment.package_id)?.activation_requirement_configured}>{busy?'Saving…':'Create enrollment'}</button></div>
      </form></>}
    </section></div>}
  </section>;
}
