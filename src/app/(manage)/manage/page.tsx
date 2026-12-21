'use client';

import {useEffect,useState} from 'react';
import {usePathname,useRouter} from 'next/navigation';
import Image from 'next/image';
import {Activity,ArrowRight,CalendarDays,ChevronDown,CircleHelp,CreditCard,LayoutDashboard,Menu,Megaphone,Settings,ShieldCheck,Users,WalletCards} from 'lucide-react';
import {signOutFromPortal} from '@/lib/queries/auth';
import {ParticipantsConsole} from '@/components/manage/ParticipantsConsole';
import {AttendanceConsole} from '@/components/manage/AttendanceConsole';
import {SessionsConsole} from '@/components/manage/SessionsConsole';
import {BatchesConsole} from '@/components/manage/BatchesConsole';
import {CashbackConsole} from '@/components/manage/CashbackConsole';
import {PaymentsConsole} from '@/components/manage/PaymentsConsole';
import {CommunityConsole} from '@/components/manage/CommunityConsole';
import {SettingsConsole} from '@/components/manage/SettingsConsole';
import {TeamNotificationMenu} from '@/components/manage/TeamNotificationMenu';
import {SupportConsole} from '@/components/manage/SupportConsole';
import {getOverviewCounts} from '@/app/(manage)/manage/overview/actions';

type Item={label:string;icon:typeof LayoutDashboard};
const items:Item[]=[{label:'Overview',icon:LayoutDashboard},{label:'Participants',icon:Users},{label:'Attendance',icon:Activity},{label:'Batches',icon:Users},{label:'Sessions',icon:CalendarDays},{label:'Cashback',icon:WalletCards},{label:'Payments',icon:CreditCard},{label:'Community',icon:Megaphone},{label:'Support',icon:CircleHelp},{label:'Settings',icon:Settings}];
const paths:Record<string,string>={Overview:'/manage',Participants:'/manage/participants',Attendance:'/manage/attendance',Batches:'/manage/batches',Sessions:'/manage/sessions',Cashback:'/manage/cashback',Payments:'/manage/payments',Community:'/manage/community',Support:'/manage/support',Settings:'/manage/settings'};
const descriptions:Record<string,{eyebrow:string;title:string;detail:string;action?:string}>={Participants:{eyebrow:'MEMBERSHIP',title:'Members',detail:'Review canonical participant profiles, memberships, batch assignments and account status.'},Attendance:{eyebrow:'PRACTICE RECORDS',title:'Attendance',detail:'Review and verify session attendance, checkpoints and available presence evidence.'}};

type OverviewCounts={participants:number;activeMemberships:number;batches:number;upcomingSessions:number;attendanceRecords:number;communityItems:number};
export default function ManagePage(){const pathname=usePathname(),router=useRouter();const active=pathname.startsWith('/manage/settings')?'Settings':items.find(({label})=>paths[label]===pathname)?.label??'Overview';const[menuOpen,setMenuOpen]=useState(false),[overviewCounts,setOverviewCounts]=useState<OverviewCounts|null>(null),[overviewError,setOverviewError]=useState(''),[overviewLoading,setOverviewLoading]=useState(false),[overviewRefresh,setOverviewRefresh]=useState(0);
 useEffect(()=>{if(active!=='Overview')return;let cancelled=false;setOverviewLoading(true);setOverviewError('');void getOverviewCounts().then(result=>{if(cancelled)return;if(result.ok)setOverviewCounts(result.data);else setOverviewError(result.message);setOverviewLoading(false)}).catch(()=>{if(!cancelled){setOverviewError('Overview data could not be loaded. Please try again.');setOverviewLoading(false)}});return()=>{cancelled=true}},[active,overviewRefresh]);
 function select(label:string){router.push(paths[label]??'/manage');setMenuOpen(false)}
 async function signOut(){await signOutFromPortal();router.push('/login/team')}
 const config=descriptions[active];
 return <main className="manage-shell"><aside className={`manage-sidebar ${menuOpen?'manage-sidebar-open':''}`}><div className="manage-brand"><Image src="/brand/udukku-logo-brown.png" alt="Udukku" width={138} height={37} priority/></div><div className="manage-label">MUSIC ROOM <span>TEAM PORTAL</span></div><nav className="manage-nav" aria-label="Management navigation">{items.map(({label,icon:Icon})=><button key={label} className={active===label?'current':''} onClick={()=>select(label)} aria-current={active===label?'page':undefined}><Icon size={17}/><span>{label}</span>{active===label&&<i/>}</button>)}</nav><div className="manage-side-footer"><button className="manage-signout" onClick={()=>void signOut()}>Sign out <ArrowRight size={14}/></button></div></aside>
 {menuOpen&&<button className="manage-scrim" aria-label="Close navigation" onClick={()=>setMenuOpen(false)}/>}
 <section className="manage-main"><header className="manage-topbar"><button className="manage-menu" aria-label="Open navigation" onClick={()=>setMenuOpen(true)}><Menu size={21}/></button><div className="manage-crumb">Team portal <span>/</span> <b>{active}</b></div><div className="manage-top-actions"><TeamNotificationMenu/><button className="manage-user" onClick={()=>select('Settings')}><span className="staff-avatar"><ShieldCheck size={16}/></span><span>Udukku team</span><ChevronDown size={14}/></button></div></header>
 <div className="manage-content">{config&&<div className="manage-page-heading"><div><div className="section-kicker">{config.eyebrow}</div><h1>{config.title}</h1><p>{config.detail}</p></div>{config.action&&<button className="manage-primary" onClick={()=>router.push('/manage/participants')}><Users size={16}/>{config.action}</button>}</div>}
 {active==='Batches'?<BatchesConsole/>:active==='Sessions'?<SessionsConsole/>:active==='Payments'?<PaymentsConsole/>:active==='Community'?<CommunityConsole/>:active==='Support'?<SupportConsole/>:active==='Settings'?<SettingsConsole/>:active==='Participants'?<ParticipantsConsole/>:active==='Attendance'?<AttendanceConsole/>:active==='Cashback'?<CashbackConsole/>:<>
 {overviewError&&<div className="members-state" role="alert"><h2>Overview data unavailable</h2><p>{overviewError}</p><button className="manage-outline" onClick={()=>{setOverviewCounts(null);setOverviewRefresh(value=>value+1)}}>Try again</button></div>}
 <div className="manage-metrics" aria-live="polite">{[{label:'Participants',count:overviewCounts?.participants,route:'Participants',note:'member accounts'},{label:'Active memberships',count:overviewCounts?.activeMemberships,route:'Participants',note:'current records'},{label:'Active batches',count:overviewCounts?.batches,route:'Batches',note:'groups'},{label:'Upcoming sessions',count:overviewCounts?.upcomingSessions,route:'Sessions',note:'scheduled'},{label:'Attendance records',count:overviewCounts?.attendanceRecords,route:'Attendance',note:'records'},{label:'Community items',count:overviewCounts?.communityItems,route:'Community',note:'announcements'}].map(metric=><button className="manage-metric" key={metric.label} onClick={()=>select(metric.route)}><span>{metric.label}</span><strong>{overviewLoading?'—':metric.count??0}</strong><small>{metric.note} <ArrowRight size={13}/></small></button>)}</div>
 <div className="manage-shortcuts">{['Participants','Attendance','Batches','Sessions','Cashback','Payments','Community','Support','Settings'].map(label=><button key={label} onClick={()=>select(label)}><span><strong>{label}</strong><small>Open {label.toLowerCase()} workspace</small></span><ArrowRight size={15}/></button>)}</div>
 </>}</div></section></main>;
}
