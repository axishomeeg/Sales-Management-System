'use client';
// Scan waybills one after another: "ship" (preparing → shipped) or "return" (→ returned).
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { scanParcel, type ScanResult } from '@/features/scan/actions';
import { FlexPrompt } from '@/features/orders/components/FlexPrompt';
import type { FlexAnswer } from '@/lib/flex';
import type { ExchangeAnswer, ScanMode } from '@/features/scan/match';

const MODES: { value: ScanMode; title: string; hint: string }[] = [
  { value: 'ship', title: 'شحن', hint: 'قيد التجهيز ← تم الشحن' },
  { value: 'return', title: 'استلام المرتجعات', hint: 'الشحنة رجعت ← مرتجع' },
];
/** A camera reads the same label many times a second: it counts once until it leaves the picture. */
const SAME_CODE_MS = 4000;

type Question = Extract<ScanResult, { kind: 'ask_flex' | 'ask_exchange' }> & { code: string };
type Entry = { key: number; kind: 'done' | 'info' | 'error'; message: string; code: string; orderId?: string; title?: string };
type Controls = { stop: () => void };

function beep(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 80 : [120, 80, 120]);
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = ok ? 1100 : 260;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.35));
    osc.onended = () => void ctx.close();
  } catch {
    // No sound on this device: the message on screen is enough.
  }
}

export function ScanStation({ initialMode }: { initialMode: ScanMode }) {
  const [mode, setMode] = useState<ScanMode>(initialMode);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [log, setLog] = useState<Entry[]>([]);
  const [camera, setCamera] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const input = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const queue = useRef<string[]>([]);
  const running = useRef(false);
  const waiting = useRef(false);
  const modeRef = useRef(mode);
  const lastSeen = useRef({ code: '', at: 0 });
  const counter = useRef(0);

  function add(entry: Omit<Entry, 'key'>) {
    counter.current += 1;
    const key = counter.current;
    setLog((old) => [{ ...entry, key }, ...old].slice(0, 50));
    beep(entry.kind === 'done');
  }

  /** A handheld scanner types into whatever is focused, so it goes back to the box (not while the camera is open: phones would pop up the keyboard). */
  function focusInput() {
    if (!video.current) input.current?.focus();
  }

  async function send(code: string, answer?: { flex?: FlexAnswer; exchange?: ExchangeAnswer }) {
    running.current = true;
    setBusy(true);
    try {
      const res = await scanParcel(code, modeRef.current, answer);
      if (res.kind === 'ask_flex' || res.kind === 'ask_exchange') {
        waiting.current = true;
        setQuestion({ ...res, code });
        beep(false);
      } else {
        waiting.current = false;
        setQuestion(null);
        add({ kind: res.kind, message: res.message, code, orderId: res.order?.id, title: res.order && `${res.order.orderNumber} ${res.order.name}` });
      }
    } catch {
      // Lost connection: allow the same label to be scanned again.
      lastSeen.current = { code: '', at: 0 };
      add({ kind: 'error', message: 'مفيش اتصال، امسح البوليصة تاني', code });
    } finally {
      running.current = false;
      setBusy(false);
      focusInput();
      void next();
    }
  }

  async function next() {
    if (running.current || waiting.current) return;
    const code = queue.current.shift();
    if (code) await send(code);
  }

  function take(raw: string) {
    const code = raw.trim();
    if (!code) return;
    if (!queue.current.includes(code)) queue.current.push(code);
    void next();
  }
  // The camera callback is created once; it must always reach the current function.
  const takeRef = useRef(take);
  useEffect(() => {
    takeRef.current = take;
  });

  function closeQuestion() {
    waiting.current = false;
    setQuestion(null);
    lastSeen.current = { code: '', at: 0 };
    void next();
    focusInput();
  }

  function switchMode(value: ScanMode) {
    modeRef.current = value;
    queue.current = [];
    waiting.current = false;
    lastSeen.current = { code: '', at: 0 };
    setMode(value);
    setQuestion(null);
    focusInput();
  }

  useEffect(() => {
    if (!camera) return;
    let controls: Controls | undefined;
    let stopped = false;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (stopped || !video.current) return;
        const started = await new BrowserMultiFormatReader().decodeFromConstraints({ video: { facingMode: 'environment' } }, video.current, (result) => {
          if (!result) return;
          const code = result.getText();
          const now = Date.now();
          const repeated = code === lastSeen.current.code && now - lastSeen.current.at < SAME_CODE_MS;
          lastSeen.current = { code, at: now };
          if (!repeated && !waiting.current) takeRef.current(code);
        });
        if (stopped) started.stop();
        else controls = started;
      } catch {
        setCameraError('تعذر تشغيل الكاميرا. اسمح للمتصفح باستخدامها، أو اكتب الرقم / استخدم قارئ الباركود.');
        setCamera(false);
      }
    })();
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, [camera]);

  return (
    <div className="max-w-2xl space-y-4">
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="tab"
            aria-selected={mode === m.value}
            onClick={() => switchMode(m.value)}
            disabled={busy}
            className={`rounded-2xl border-2 p-3 text-start transition ${
              mode !== m.value ? 'border-stone-200 bg-white text-stone-500' : m.value === 'ship' ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-orange-600 bg-orange-50 text-orange-900'
            }`}
          >
            <span className="block font-bold">{m.title}</span>
            <span className="block text-xs">{m.hint}</span>
          </button>
        ))}
      </div>

      <form
        className="card space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setText('');
          // Answer the open question first; a second parcel scanned meanwhile is not recorded.
          if (question) return beep(false);
          take(text);
        }}
      >
        {question && <p className="alert-warn">جاوب السؤال اللي تحت الأول، وبعدين كمّل مسح.</p>}
        <label className="block">
          <span className="label">رقم التتبع أو رقم الطلب</span>
          <input ref={input} autoFocus value={text} onChange={(e) => setText(e.target.value)} className="input text-lg" dir={text ? 'ltr' : 'rtl'} inputMode="text" autoComplete="off" placeholder="امسح أو اكتب الرقم واضغط Enter" />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          {/* Never disabled: a disabled button also blocks the Enter a barcode reader sends. */}
          <button className="btn btn-primary">
            تسجيل
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setCameraError('');
              setCamera((on) => !on);
            }}
          >
            {camera ? 'قفل الكاميرا' : 'امسح بالكاميرا'}
          </button>
          {busy && <span className="text-sm text-stone-500">جارٍ التسجيل…</span>}
        </div>
        {cameraError && <p className="alert-error">{cameraError}</p>}
        {camera && <video ref={video} className="w-full rounded-xl bg-black" muted playsInline />}
      </form>

      {question && (
        <div className="card space-y-3 border-amber-300" aria-live="assertive">
          <p className="font-bold">
            {question.order.orderNumber} {question.order.name}
          </p>
          {question.kind === 'ask_flex' ? (
            <FlexPrompt key={question.order.id} suggested={question.suggested} pending={busy} onAnswer={(flex) => void send(question.code, { flex })} onCancel={closeQuestion} />
          ) : (
            <div className="space-y-2">
              <p className="text-sm">{question.delivered ? 'القطعة القديمة وصلت المخزن. حالتها إيه؟' : 'دي شحنة استبدال. اللي راجع ده إيه؟'}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send(question.code, { exchange: 'good' })}>
                  {question.delivered ? 'سليمة (ترجع للمخزون)' : 'القطعة القديمة، سليمة (العميل استلم الجديدة)'}
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => void send(question.code, { exchange: 'damaged' })}>
                  {question.delivered ? 'تالفة' : 'القطعة القديمة، تالفة'}
                </button>
                {!question.delivered && (
                  <button type="button" className="btn" disabled={busy} onClick={() => void send(question.code, { exchange: 'refused' })}>
                    القطعة الجديدة (العميل رفض الاستبدال)
                  </button>
                )}
                <button type="button" className="btn" disabled={busy} onClick={closeQuestion}>
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ul className="space-y-2" aria-live="polite">
        {log.map((e) => (
          <li key={e.key} className={e.kind === 'done' ? 'alert-ok' : e.kind === 'error' ? 'alert-error' : 'alert-warn'}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-bold">
                {e.orderId ? <Link href={`/orders/${e.orderId}`}>{e.title}</Link> : 'لم يتم التسجيل'}
              </span>
              <span className="text-xs opacity-70" dir="ltr">
                {e.code.slice(0, 40)}
              </span>
            </div>
            <div>{e.message}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
