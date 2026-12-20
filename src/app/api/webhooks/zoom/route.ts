import { createHmac, timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
/* eslint-disable @typescript-eslint/no-explicit-any -- Zoom's webhook payload is provider-defined and versioned. */

export const runtime = 'nodejs';
const text=(value:unknown)=>typeof value==='string'?value:'';
function admin(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL;const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)return null;return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});}
export async function POST(request:NextRequest){
 const secret=process.env.ZOOM_WEBHOOK_SECRET_TOKEN;if(!secret)return NextResponse.json({error:'Webhook is not configured.'},{status:503});
 const raw=await request.text();let body:any;try{body=JSON.parse(raw);}catch{return NextResponse.json({error:'Invalid JSON.'},{status:400});}
 if(body?.event==='endpoint.url_validation'){
  const plain=text(body?.payload?.plainToken);if(!plain)return NextResponse.json({error:'Missing validation token.'},{status:400});
  const encryptedToken=createHmac('sha256',secret).update(plain).digest('hex');return NextResponse.json({plainToken:plain,encryptedToken});
 }
 const timestamp=request.headers.get('x-zm-request-timestamp')??'';const signature=request.headers.get('x-zm-signature')??'';
 if(!/^\d+$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300)return NextResponse.json({error:'Stale webhook timestamp.'},{status:401});
 const expected=`v0=${createHmac('sha256',secret).update(`v0:${timestamp}:${raw}`).digest('hex')}`;
 const actual=Buffer.from(signature);const expectedBytes=Buffer.from(expected);if(actual.length!==expectedBytes.length||!timingSafeEqual(actual,expectedBytes))return NextResponse.json({error:'Invalid signature.'},{status:401});
 const db=admin();if(!db)return NextResponse.json({error:'Webhook storage is not configured.'},{status:503});
 const participantForEvent=body?.payload?.object?.participant??{};const eventId=[text(body?.event),text(body?.event_ts),text(participantForEvent.user_id||participantForEvent.id||participantForEvent.email)].filter(Boolean).join(':');const providerMeetingId=String(body?.payload?.object?.id??'');const eventName=text(body?.event);
 if(!eventId||!providerMeetingId)return NextResponse.json({error:'Incomplete meeting event.'},{status:400});
 const {data:stored,error:storeError}=await db.from('zoom_webhook_events').upsert({provider_event_id:eventId,provider_meeting_id:providerMeetingId,event_type:eventName,occurred_at:body?.event_ts?new Date(Number(body.event_ts)).toISOString():null,payload:body,received_at:new Date().toISOString()},{onConflict:'provider_event_id',ignoreDuplicates:true}).select('webhook_event_id').maybeSingle();
 if(storeError)return NextResponse.json({error:'Could not store webhook.'},{status:500});if(!stored)return NextResponse.json({received:true,duplicate:true});
 const join=eventName==='meeting.participant_joined';const leave=eventName==='meeting.participant_left';if(!join&&!leave){await db.from('zoom_webhook_events').update({processed_at:new Date().toISOString()}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({received:true,processed:false});}
 const obj=body?.payload?.object??{};const participant=obj?.participant??{};const identity=[text(participant.user_id),text(participant.id),text(participant.email)].filter(Boolean);
 const {data:meeting}=await db.from('session_meetings').select('session_id').eq('provider','zoom').eq('provider_meeting_id',providerMeetingId).maybeSingle();
 if(!meeting){await db.from('zoom_webhook_events').update({processing_error:'No matching session meeting reference.'}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({received:true,processed:false});}
 let userId:string|null=null;
 if(identity.length){const {data:mapping}=await db.from('zoom_identity_mappings').select('user_id').in('provider_identity',identity).limit(1).maybeSingle();userId=mapping?.user_id??null;}
 if(!userId&&text(participant.email)){const {data:p}=await db.from('profiles').select('user_id').ilike('email',text(participant.email)).maybeSingle();userId=p?.user_id??null;}
 if(!userId){await db.from('zoom_webhook_events').update({processing_error:'Participant identity is not matched to a member.'}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({received:true,processed:false});}
 const {data:attendance}=await db.from('attendance').select('attendance_id').eq('session_id',meeting.session_id).eq('user_id',userId).maybeSingle();
 const occurredAt=text(participant.join_time||participant.leave_time)||new Date().toISOString();
 if(join){const {error}=await db.from('attendance_intervals').insert({session_id:meeting.session_id,user_id:userId,attendance_id:attendance?.attendance_id??null,joined_at:occurredAt,source:'zoom_webhook',verified:false,source_event_id:eventId});if(error&&error.code!=='23505'){await db.from('zoom_webhook_events').update({processing_error:'Could not record join interval.'}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({error:'Join event processing failed.'},{status:500});}}
 else {const {data:interval}=await db.from('attendance_intervals').select('interval_id').eq('session_id',meeting.session_id).eq('user_id',userId).is('left_at',null).order('joined_at',{ascending:false}).limit(1).maybeSingle();if(interval){await db.from('attendance_intervals').update({left_at:occurredAt}).eq('interval_id',interval.interval_id);}else{await db.from('zoom_webhook_events').update({processing_error:'Leave received without an open matching join.'}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({received:true,processed:false});}}
 await db.from('zoom_webhook_events').update({processed_at:new Date().toISOString(),processing_error:null}).eq('webhook_event_id',stored.webhook_event_id);return NextResponse.json({received:true,processed:true});
}
