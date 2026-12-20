'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type CalendarBatch={batch_id:string;name:string;recurring_days:number[];starts_at_local:string|null;ends_at_local:string|null;timezone?:string};
const labelTime=(value:string|null)=>value?.slice(0,5)??'';

export function RecurringBatchCalendar({batches,heading='Recurring batch calendar'}:{batches:CalendarBatch[];heading?:string}) {
  const [cursor,setCursor]=useState(()=>new Date(new Date().getFullYear(),new Date().getMonth(),1));
  const monthStart=new Date(cursor.getFullYear(),cursor.getMonth(),1);
  const gridStart=new Date(cursor.getFullYear(),cursor.getMonth(),1-monthStart.getDay());
  const days=Array.from({length:42},(_,i)=>new Date(gridStart.getFullYear(),gridStart.getMonth(),gridStart.getDate()+i));
  const monthLabel=cursor.toLocaleDateString('en-IN',{month:'long',year:'numeric'});
  return <section className="recurring-batch-calendar" aria-label={heading}>
    <header><div><span className="sessions-kicker">WEEKLY RECURRENCE</span><h2>{heading}</h2></div><div className="recurring-calendar-nav"><button aria-label="Previous month" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()-1,1))}><ChevronLeft size={16}/></button><strong>{monthLabel}</strong><button aria-label="Next month" onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+1,1))}><ChevronRight size={16}/></button></div></header>
    <div className="recurring-calendar-grid recurring-calendar-weekdays">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><span key={d}>{d}</span>)}</div>
    <div className="recurring-calendar-grid">{days.map(date=>{const dateKey=`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;const onDay=batches.filter(b=>b.recurring_days.includes(date.getDay()));return <article key={dateKey} className={`${date.getMonth()===cursor.getMonth()?'':'outside-month'} ${onDay.length?'has-recurring-batches':''}`}><time dateTime={dateKey}>{date.getDate()}</time>{onDay.map(batch=><span className="recurring-calendar-event" key={batch.batch_id}><b>{batch.name}</b><small>{labelTime(batch.starts_at_local)}{batch.ends_at_local?`–${labelTime(batch.ends_at_local)}`:''}</small></span>)}</article>})}</div>
    <p className="recurring-calendar-note">Highlighted dates show the batch’s weekly pattern. Individual scheduled meetings appear in Sessions.</p>
  </section>;
}
