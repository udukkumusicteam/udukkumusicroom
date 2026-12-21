'use server';
import 'server-only';
import {revalidatePath} from 'next/cache';
import {createClient} from '@/lib/supabase/server';
type Notification={notification_id:string;title:string;body:string;category:string;read_at:string|null;created_at:string};
type Result<T>={ok:true;data:T}|{ok:false;message:string};
async function clientForUser(){const client=await createClient();if(!client)return null;const{data:{user},error}=await client.auth.getUser();return error||!user?null:{client,userId:user.id}}
export async function getTeamNotifications():Promise<Result<{notifications:Notification[];unread:number}>>{const actor=await clientForUser();if(!actor)return{ok:false,message:'Sign in again to view notifications.'};const{data,error}=await actor.client.from('notifications').select('notification_id,title,body,category,read_at,created_at').eq('user_id',actor.userId).order('created_at',{ascending:false}).limit(30);if(error)return{ok:false,message:'Notifications could not be loaded.'};const rows=(data??[]) as Notification[];return{ok:true,data:{notifications:rows,unread:rows.filter(n=>!n.read_at).length}}}
export async function markTeamNotificationRead(id:string):Promise<Result<{read:true}>>{if(!id||id.length>80)return{ok:false,message:'Invalid notification.'};const actor=await clientForUser();if(!actor)return{ok:false,message:'Sign in again.'};const{data,error}=await actor.client.from('notifications').update({read_at:new Date().toISOString()}).eq('notification_id',id).eq('user_id',actor.userId).is('read_at',null).select('notification_id').maybeSingle();if(error)return{ok:false,message:'Notification could not be marked read.'};if(data){revalidatePath('/manage');return{ok:true,data:{read:true}}}return{ok:false,message:'Notification was already read or is unavailable.'}}
