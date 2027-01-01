'use client';
import { useEffect, useRef, useState } from 'react';
import { Field } from '@/components/ui';
import { AD_PLATFORMS } from '@/lib/constants';
import type { ExpenseCategory } from '@/lib/types';

/** Category, plus the platform when it is an advertising one. */
export function CategoryFields({ categories, category, platform }: { categories: ExpenseCategory[]; category: number | ''; platform: string }) {
  const [chosen, setChosen] = useState(String(category));
  const select = useRef<HTMLSelectElement>(null);
  // The "add another" form clears itself after saving: follow it.
  useEffect(() => {
    const form = select.current?.form;
    const reset = () => setChosen(String(category));
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, [category]);
  const ads = categories.find((c) => String(c.id) === chosen)?.is_ads;
  return (
    <>
      <Field label="التصنيف">
        <select ref={select} name="category_id" value={chosen} onChange={(e) => setChosen(e.target.value)} className="input">
          <option value="">— بدون —</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      {ads && (
        <Field label="منصة الإعلان">
          <select name="ad_platform" defaultValue={platform || 'Meta'} className="input">
            {AD_PLATFORMS.map((p) => <option key={p}>{p}</option>)}
          </select>
        </Field>
      )}
    </>
  );
}
