'use server';

import { createClient } from '@/lib/supabase/server';

type Result<T> = { ok: true; data: T } | { ok: false; message: string };
export type MemberNotification = { notification_id: string; title: string; body: string; category: string; read_at: string | null; created_at: string };
export async function getMemberNotifications(): Promise<Result<{ notifications: MemberNotification[]; unread: number }>> {
  const client = await createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { ok: false, message: 'Sign in to view notifications.' };
  const [list, unreadResult] = await Promise.all([
    client.from('notifications').select('notification_id,title,body,category,read_at,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
    client.from('notifications').select('notification_id', { count: 'exact', head: true }).eq('user_id', user.id).is('read_at', null),
  ]);
  if (list.error || unreadResult.error) return { ok: false, message: 'Your notifications could not be loaded.' };
  const notifications = (list.data ?? []) as MemberNotification[];
  return { ok: true, data: { notifications, unread: unreadResult.count ?? 0 } };
}
export async function markMemberNotificationRead(notificationId: string): Promise<Result<{ read: true }>> {
  const client = await createClient();
  if (!client) return { ok: false, message: 'Secure sign-in is not configured.' };
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { ok: false, message: 'Sign in again.' };
  const { data, error } = await client.from('notifications').update({ read_at: new Date().toISOString() }).eq('notification_id', notificationId).eq('user_id', user.id).is('read_at', null).select('notification_id').maybeSingle();
  if (error) return { ok: false, message: 'This notification could not be updated.' };
  return data ? { ok: true, data: { read: true } } : { ok: false, message: 'Notification not found or already read.' };
}
