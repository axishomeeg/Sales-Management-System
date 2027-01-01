// An attachment of a conversation, fetched from WhatsApp for a signed-in person who may see the conversation.
// Nothing is stored here: WhatsApp keeps the file for a limited time.
import { NextResponse, type NextRequest } from 'next/server';
import { getApiConnection } from '@/features/messaging/connection';
import { fetchMedia, mediaHeaders } from '@/features/messaging/whatsapp';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const text = (status: number, message: string) => new NextResponse(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } });

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('orders.view')) && !(await allowed('customers.view'))) return text(403, 'ليس لديك صلاحية');
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return text(404, 'غير موجود');
  const db = await createClient();
  const { data } = await db.from('wa_messages').select('media_id,media_mime,media_name,source').eq('id', id).maybeSingle();
  const message = data as { media_id: string | null; media_mime: string | null; media_name: string | null; source: string } | null;
  if (!message?.media_id || (message.source !== 'whatsapp' && message.source !== 'business_app')) return text(404, 'غير موجود');
  const connection = await getApiConnection(db);
  if (!connection) return text(404, 'ربط واتساب API مش متجهز');
  const file = await fetchMedia(connection, message.media_id, request.headers.get('range')).catch(() => null);
  if (!file) return text(404, 'الملف مش متاح: واتساب بيحتفظ بالملفات لفترة محدودة');
  const headers = new Headers(mediaHeaders(message.media_mime, message.media_name));
  // A compressed answer is opened on the way, so its length no longer matches.
  for (const name of file.headers.has('content-encoding') ? [] : ['content-length', 'content-range', 'accept-ranges']) {
    const value = file.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new NextResponse(file.body, { status: file.status, headers });
}
