import { countAlerts } from '@/features/alerts/data';

// Polled by the menu while the system is open. A plain request (not a server action) so it never
// holds up page navigation. Runs as the signed-in user; anonymous requests are redirected by src/proxy.ts.
export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json({ count: await countAlerts() }, { headers: { 'Cache-Control': 'no-store' } });
}
