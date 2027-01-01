import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** The stored photo or PDF of a supplier invoice, for people who may see purchase costs. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('finance'))) return new Response('غير مسموح', { status: 403 });
  const { id } = await params;
  const { data } = await (await createClient()).from('purchase_attachments').select('file_name,mime,data').eq('id', id).maybeSingle();
  if (!data) return new Response('الملف غير موجود', { status: 404 });
  return new Response(Buffer.from(data.data, 'base64') as unknown as BodyInit, {
    headers: {
      'content-type': data.mime,
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(data.file_name)}`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
