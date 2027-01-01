import { createBrowserClient } from '@supabase/ssr';

/** Browser client (only needed for client-side realtime/queries; the app mostly uses server actions). */
export function createClient() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
