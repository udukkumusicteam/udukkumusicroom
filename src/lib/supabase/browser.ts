'use client';

import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createBrowserClient(url, key);
}

// Browser queries use the locally persisted session to identify the current user.
// Authorization remains enforced by Supabase RLS on every data request.
export async function getBrowserUser(client: NonNullable<ReturnType<typeof createClient>>) {
  const { data, error } = await client.auth.getSession();
  return { data: { user: data.session?.user ?? null }, error };
}
