'use client';
import { useActionState, useRef, useState, useTransition } from 'react';
import type { FormState } from '@/lib/form';
import { MAX_ATTACHMENT_BYTES } from '../constants';

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Phone photos are several megabytes: shrink them to a readable JPEG before sending. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file;
  const image = await createImageBitmap(file);
  let side = 1800;
  let quality = 0.82;
  for (;;) {
    const scale = Math.min(1, side / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('encode'))), 'image/jpeg', quality));
    if (blob.size <= MAX_ATTACHMENT_BYTES || side <= 800) return blob;
    side -= 250;
    quality -= 0.05;
  }
}

export function AttachmentUpload({ action }: { action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [, start] = useTransition();
  const [problem, setProblem] = useState('');
  const [working, setWorking] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function send(file: File) {
    setProblem('');
    setWorking(true);
    try {
      const blob = await shrink(file);
      if (blob.size > MAX_ATTACHMENT_BYTES) {
        setProblem('الملف أكبر من 1.4 ميجا. صوّره بدل الـ PDF أو صغّره.');
        return;
      }
      const fd = new FormData();
      fd.set('file_name', file.name);
      fd.set('data', await base64(blob));
      start(() => formAction(fd));
    } catch {
      setProblem('الملف ده مش مقروء. جرّب صورة JPG أو PNG.');
    } finally {
      setWorking(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        aria-label="ارفاق صورة الفاتورة"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        disabled={working || pending}
        className="block w-full text-sm"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void send(file);
        }}
      />
      {(working || pending) && <p className="text-sm text-stone-500">جارٍ الرفع…</p>}
      {problem && <p className="alert-error" role="alert">{problem}</p>}
      {!problem && state?.error && <p className="alert-error" role="alert">{state.error}</p>}
      {state?.ok && !pending && !problem && <p className="alert-ok" role="status">اترفع</p>}
    </div>
  );
}
