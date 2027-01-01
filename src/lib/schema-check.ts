import { createClient } from '@/lib/supabase/server';

// Postgres and PostgREST codes for "that table or column is not there".
const MISSING = new Set(['42P01', '42703', 'PGRST204', 'PGRST205']);

// Once the database has been seen up to date it stays so: this server instance stops asking.
let upToDate = false;

/** True only when the database clearly predates the code, so the screens can say so instead of failing. */
export async function databaseIsBehind(): Promise<boolean> {
  if (upToDate) return false;
  // Added by the newest migration, which runs in one transaction, so one column is enough.
  const { error } = await (await createClient()).from('orders').select('store_ref').limit(1);
  if (error) return MISSING.has(error.code);
  upToDate = true;
  return false;
}
