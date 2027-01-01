// Adds the store orders that are ready, for the signed-in person who has the system open.
// A route (not a server action) so that it never makes the person's own clicks wait behind it.
import { autoAddStoreOrders } from '@/features/channels/actions';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  // Only our own pages may ask.
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (origin && new URL(origin).host !== host) return new Response(null, { status: 403 });
  return Response.json({ added: await autoAddStoreOrders() });
}
