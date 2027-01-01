// The messages of a conversation (server component).
import Link from 'next/link';
import type { ThreadMessage } from '@/features/messaging/data';
import { KIND_LABELS, MESSAGE_SOURCES, MESSAGE_STATUS } from '@/features/messaging/types';
import { cairoDate, fmtDate, fmtTime } from '@/lib/format';
import { MessageTools } from './MessageTools';

type Props = {
  messages: ThreadMessage[];
  orders: { id: string; order_number: string }[];
  canEdit: boolean;
  canDelete: boolean;
  /** True when an API key is saved, so attachments can be fetched. */
  files: boolean;
  /** Set when the customer has more than one number, to show which one. */
  phoneOf?: Map<string, string>;
  orderId?: string;
};

export function Thread({ messages, orders, canEdit, canDelete, files, phoneOf, orderId }: Props) {
  if (!messages.length) return <p className="card mb-4 text-center text-muted">لسه مفيش رسائل مسجلة.</p>;
  const days = messages.map((m) => cairoDate(m.sent_at));
  return (
    <ol id="thread" className="card mb-4 flex max-h-[32rem] flex-col gap-2 overflow-y-auto" aria-label="الرسائل">
      {messages.map((m, i) => {
        const date = days[i]!;
        const newDay = date !== days[i - 1];
        const status = m.direction === 'out' ? MESSAGE_STATUS[m.status ?? ''] : undefined;
        const side = m.direction === 'out' ? 'justify-end' : m.direction === 'in' ? 'justify-start' : 'justify-center';
        const tone =
          m.direction === 'out' ? 'bg-emerald-50 border-emerald-200'
          : m.direction === 'in' ? 'bg-stone-50 border-stone-200'
          : 'bg-amber-50 border-amber-200 text-amber-900';
        const removable = canDelete && (m.source === 'manual' || m.source === 'system') && !m.provider_message_id && !m.external_ref;
        return (
          <li key={m.id} className="flex flex-col gap-2">
            {newDay && <span className="mx-auto my-1 text-xs text-muted">{fmtDate(date)}</span>}
            <div className={`flex ${side}`} data-direction={m.direction}>
              <div className={`msg max-w-[85%] rounded-xl border px-3 py-2 text-sm sm:max-w-[70%] ${tone} ${orderId && m.order_id === orderId ? 'ring-1 ring-brand/40' : ''}`}>
                {m.direction === 'internal' && <div className="text-xs font-semibold">{m.kind === 'event' ? 'حدث' : 'ملاحظة داخلية'}</div>}
                {KIND_LABELS[m.kind] && <Attachment message={m} files={files} />}
                {m.body ? (
                  <p className="whitespace-pre-wrap break-words" dir="auto">{m.body}</p>
                ) : !m.content_known ? (
                  <p className="italic opacity-70">
                    نص الرسالة مش متاح للسيستم{m.template_name ? ` — قالب: ${m.template_name}` : ''}
                  </p>
                ) : null}
                {m.status === 'failed' && <p className="text-xs font-semibold text-red-700">ما اتبعتتش{m.error ? `: ${m.error}` : ''}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] opacity-70">
                  <span>{fmtTime(m.sent_at)}</span>
                  <span>{MESSAGE_SOURCES[m.source] ?? m.source}{m.user_name ? ` · ${m.user_name}` : ''}</span>
                  {phoneOf && <span dir="ltr">{phoneOf.get(m.conversation_id)}</span>}
                  {m.order_id && m.orders && m.order_id !== orderId && <Link href={`/orders/${m.order_id}`}>طلب {m.orders.order_number}</Link>}
                  {status && (
                    <span title={status.label} className={m.status === 'read' ? 'font-bold text-sky-700' : m.status === 'failed' ? 'font-bold text-red-700' : 'font-bold'}>
                      {status.mark} <span className="font-normal">{m.status === 'logged' ? 'مسجلة' : status.label}</span>
                    </span>
                  )}
                </div>
                {canEdit && <MessageTools id={m.id} orderId={m.order_id} orders={orders} removable={removable} />}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Attachment({ message: m, files }: { message: ThreadMessage; files: boolean }) {
  const label = `${KIND_LABELS[m.kind]}${m.media_name ? `: ${m.media_name}` : ''}`;
  // Only what WhatsApp itself reported has a file we can ask it for.
  const url = files && m.media_id && (m.source === 'whatsapp' || m.source === 'business_app') ? `/api/media/${m.id}` : null;
  const needsFile = m.kind !== 'location' && m.kind !== 'contact';
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold">
        [{label}] {needsFile && !url && <span className="font-normal opacity-70">{files ? 'الملف مش متاح للسيستم' : 'الملف نفسه بيتعرض بعد تفعيل الربط'}</span>}
      </div>
      {url && (m.kind === 'image' || m.kind === 'sticker') && (
        // A private file behind our own login: the image optimizer cannot fetch it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={label} loading="lazy" className="max-h-64 rounded-lg" />
      )}
      {url && m.kind === 'audio' && <audio controls preload="none" src={url} className="w-64 max-w-full" />}
      {url && m.kind === 'video' && <video controls preload="none" src={url} className="max-h-64 rounded-lg" />}
      {url && <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs">فتح الملف</a>}
    </div>
  );
}
