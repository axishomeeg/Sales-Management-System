'use client';
// Ticking orders is always available; the bar at the bottom acts on whatever is ticked.
import { useRouter } from 'next/navigation';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Icon } from '@/components/ui/Icon';
import { BULK_STATUSES } from '@/features/orders/bulk';
import { bulkSetCarrier, bulkSetSource, bulkSetStatus, type BulkResponse, type BulkResult } from '@/features/orders/bulk-actions';
import { sendToBosta } from '@/features/orders/bosta-actions';
import { ORDER_SOURCES, ORDER_STATUSES, labelOf } from '@/lib/constants';

type Ctx = { selected: Set<string>; toggle: (id: string) => void; setAll: (on: boolean) => void; all: boolean; busy: boolean };
const Selection = createContext<Ctx | null>(null);
const useSelection = () => {
  const ctx = useContext(Selection);
  if (!ctx) throw new Error('OrderSelection is missing');
  return ctx;
};

export function OrderSelection({
  children,
  ids,
  sendable,
  carriers,
  canEdit,
  canStatus,
}: {
  children: ReactNode;
  /** Every order on the screen. */
  ids: string[];
  /** The ones that can go to Bosta now. */
  sendable: string[];
  carriers: { id: string; name: string }[];
  canEdit: boolean;
  canStatus: boolean;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<BulkResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Only rows still on the screen count (filters and pages change the list).
  const chosen = ids.filter((id) => picked.has(id));
  const forBosta = chosen.filter((id) => sendable.includes(id));
  const selected = new Set(chosen);
  const all = ids.length > 0 && chosen.length === ids.length;
  const busy = progress !== null;

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const setAll = (on: boolean) => setPicked(on ? new Set(ids) : new Set());

  async function run(list: string[], size: number, step: (group: string[]) => Promise<BulkResponse & { stop?: boolean }>) {
    setError(null);
    setResults([]);
    setProgress({ done: 0, total: list.length });
    const done: BulkResult[] = [];
    try {
      for (let i = 0; i < list.length; i += size) {
        const res = await step(list.slice(i, i + size));
        if ('error' in res) {
          setError(res.error);
          break;
        }
        done.push(...res.results);
        setResults([...done]);
        setProgress({ done: done.length, total: list.length });
        if (res.stop) break;
      }
    } catch {
      setError('الاتصال انقطع في النص. حدّث الصفحة وراجع الطلبات قبل ما تعيد');
    } finally {
      setProgress(null);
      router.refresh();
    }
  }

  const apply = (label: string, step: (group: string[]) => Promise<BulkResponse>) => {
    if (!window.confirm(`${label} لعدد ${chosen.length} طلب؟`)) return;
    void run(chosen, 10, step);
  };
  const send = () => {
    if (!window.confirm(`هيتعمل ${forBosta.length} شحنة حقيقية في بوسطة، والطلبات المقبولة هتتحول «قيد التجهيز». تكمل؟`)) return;
    void run(forBosta, 3, sendToBosta);
  };
  const query = chosen.join(',');
  const failed = results.filter((r) => !r.ok);
  const done = results.filter((r) => r.ok);

  return (
    <Selection.Provider value={{ selected, toggle, setAll, all, busy }}>
      {error && <p className="alert-error mb-3" role="alert">{error}</p>}
      {results.length > 0 && !busy && (
        <div className={`mb-3 ${failed.length ? 'alert-warn' : 'alert-ok'}`} role="status">
          <div className="flex items-start justify-between gap-3">
            <b>تم {done.length}{failed.length ? `، و${failed.length} ما تمش` : ''}</b>
            <button type="button" className="btn btn-sm" onClick={() => setResults([])}>إغلاق</button>
          </div>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
            {[...failed, ...done].map((r) => (
              <li key={r.id}>
                {r.ok ? '✓' : '✕'} <a href={`/orders/${r.id}`}>{r.orderNumber}</a> — {r.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
      {chosen.length > 0 && (
        <div className="no-print sticky bottom-3 z-20 mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-ink/30 bg-surface p-3 shadow-2xl" role="region" aria-label="إجراءات الطلبات المحددة">
          <span className="me-1 text-sm font-bold text-ink">
            {progress ? `جارٍ التنفيذ… ${progress.done} من ${progress.total}` : `محدد ${chosen.length}`}
          </span>
          <a className="btn btn-sm btn-primary hover:no-underline" href={`/invoices/print?ids=${query}`} target="_blank" rel="noopener">
            <Icon name="print" className="h-4 w-4" />طباعة الفواتير
          </a>
          <a className="btn btn-sm hover:no-underline" href={`/invoices/labels?ids=${query}`} target="_blank" rel="noopener">طباعة البوالص</a>
          <a className="btn btn-sm hover:no-underline" href={`/api/orders/export?ids=${query}`}>تصدير Excel</a>
          {forBosta.length > 0 && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={send}>إرسال لبوسطة ({forBosta.length})</button>
          )}
          {canStatus && (
            <select className="input !w-auto !py-1 !text-xs" aria-label="تغيير حالة المحدد" disabled={busy} value=""
              onChange={(e) => {
                const status = e.target.value;
                if (status) apply(`تغيير الحالة إلى «${labelOf(ORDER_STATUSES, status)}»`, (g) => bulkSetStatus(g, status));
              }}>
              <option value="">تغيير الحالة…</option>
              {BULK_STATUSES.map((s) => <option key={s} value={s}>{labelOf(ORDER_STATUSES, s)}</option>)}
            </select>
          )}
          {canEdit && (
            <>
              <select className="input !w-auto !py-1 !text-xs" aria-label="شركة شحن المحدد" disabled={busy} value=""
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) apply(`تحديد شركة الشحن «${carriers.find((c) => c.id === id)?.name}»`, (g) => bulkSetCarrier(g, id));
                }}>
                <option value="">شركة الشحن…</option>
                {carriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <select className="input !w-auto !py-1 !text-xs" aria-label="مصدر المحدد" disabled={busy} value=""
                onChange={(e) => {
                  const source = e.target.value;
                  if (source) apply(`تحديد المصدر «${labelOf(ORDER_SOURCES, source)}»`, (g) => bulkSetSource(g, source));
                }}>
                <option value="">المصدر…</option>
                {ORDER_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </>
          )}
          <button type="button" className="btn btn-sm ms-auto" disabled={busy} onClick={() => setAll(false)}>إلغاء التحديد</button>
        </div>
      )}
    </Selection.Provider>
  );
}

export function SelectAll() {
  const { all, setAll, busy } = useSelection();
  return <input type="checkbox" className="h-4 w-4 accent-[#231f20]" aria-label="تحديد كل الطلبات المعروضة" checked={all} disabled={busy} onChange={(e) => setAll(e.target.checked)} />;
}

export function RowCheck({ id, label }: { id: string; label: string }) {
  const { selected, toggle, busy } = useSelection();
  return <input type="checkbox" className="h-4 w-4 accent-[#231f20]" aria-label={`تحديد الطلب ${label}`} checked={selected.has(id)} disabled={busy} onChange={() => toggle(id)} />;
}
