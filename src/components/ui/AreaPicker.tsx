'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DistrictOption } from '@/lib/area-match';
import { arabicTokens } from '@/lib/arabic';
import { districtLabel } from '@/lib/area-match';

type Suggestion = { id: string; name: string; zone: string | null };
const cache = new Map<number, DistrictOption[]>();

/**
 * Governorate → district selector (Bosta's list), with a suggestion read from the typed address.
 * The suggestion is only offered; nothing is chosen until the person taps it.
 */
export function AreaPicker({
  governorateId,
  address,
  value,
  onChange,
  disabled = false,
  canSuggest = true,
}: {
  governorateId: string;
  address: string;
  value: string;
  onChange: (id: string, name: string) => void;
  disabled?: boolean;
  canSuggest?: boolean;
}) {
  const gov = Number(governorateId) || 0;
  const [list, setList] = useState<{ gov: number; items: DistrictOption[] }>({ gov: 0, items: [] });
  const [filter, setFilter] = useState('');
  const [suggestions, setSuggestions] = useState<{ key: string; items: Suggestion[]; by?: string; note?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef('');
  const items = useMemo(() => (list.gov === gov ? list.items : []), [list, gov]);
  const loaded = list.gov === gov;

  useEffect(() => {
    setFilter('');
    if (!gov) return;
    const hit = cache.get(gov);
    if (hit) {
      setList({ gov, items: hit });
      return;
    }
    let cancelled = false;
    fetch(`/api/areas?governorate=${gov}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { districts?: DistrictOption[] } | null) => {
        if (cancelled) return;
        if (d?.districts?.length) cache.set(gov, d.districts);
        setList({ gov, items: d?.districts ?? [] });
      })
      .catch(() => !cancelled && setList({ gov, items: [] }));
    return () => {
      cancelled = true;
    };
  }, [gov]);

  const text = address.trim();
  const key = `${gov}|${text}`;
  const suggest = useCallback(async () => {
    asked.current = key;
    setBusy(true);
    try {
      const res = await fetch('/api/areas/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: text, governorate: gov }) });
      const data = res.ok ? await res.json() : null;
      if (asked.current === key) setSuggestions({ key, items: data?.suggestions ?? [], by: data?.by, note: res.ok ? data?.note : 'تعذر اقتراح المنطقة' });
    } catch {
      if (asked.current === key) setSuggestions({ key, items: [], note: 'تعذر اقتراح المنطقة' });
    } finally {
      if (asked.current === key) setBusy(false);
    }
  }, [key, text, gov]);

  // Analyse the address automatically once the person stops typing, while no district is chosen.
  useEffect(() => {
    if (!canSuggest || disabled || value || !gov || text.length < 8 || !items.length || asked.current === key) return;
    const t = setTimeout(suggest, 1200);
    return () => clearTimeout(t);
  }, [canSuggest, disabled, value, gov, text, items.length, key, suggest]);

  const visible = useMemo(() => {
    const words = arabicTokens(filter);
    if (!words.length) return items;
    return items.filter((d) => {
      const hay = arabicTokens(`${d.alt ?? ''} ${d.name} ${d.zoneAlt ?? ''} ${d.zone ?? ''}`).join(' ');
      return d.id === value || words.every((w) => hay.includes(w));
    });
  }, [items, filter, value]);

  const choose = (id: string) => {
    const d = items.find((x) => x.id === id);
    onChange(id, d ? d.alt || d.name : '');
  };

  if (!gov) return <p className="py-2 text-xs text-stone-400">اختر المحافظة الأول</p>;
  if (loaded && !items.length) return <p className="py-2 text-xs text-stone-400">مفيش مناطق محفوظة للمحافظة دي. اسحبها من «إعدادات الربط».</p>;

  const offered = suggestions?.key === key ? suggestions.items.filter((s) => s.id !== value) : [];
  return (
    <div className="space-y-1.5">
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        disabled={disabled}
        className="input !py-1 text-xs"
        placeholder="ابحث في المناطق…"
        aria-label="ابحث في المناطق"
      />
      <select value={loaded ? value : ''} onChange={(e) => choose(e.target.value)} disabled={disabled || !loaded} className="input" aria-label="منطقة بوسطة">
        <option value="">{loaded ? `— اختر المنطقة (${visible.length}) —` : 'جارٍ التحميل…'}</option>
        {visible.map((d) => (
          <option key={d.id} value={d.id}>
            {districtLabel(d)}
          </option>
        ))}
      </select>
      {canSuggest && !disabled && text.length >= 4 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-live="polite">
          {offered.length > 0 && <span className="font-semibold text-stone-600">{suggestions?.by === 'ai' ? 'اقتراح الذكاء الاصطناعي:' : 'مقترح من العنوان:'}</span>}
          {offered.map((s) => (
            <button key={s.id} type="button" onClick={() => choose(s.id)} className="btn btn-sm !border-emerald-300 !bg-emerald-50 !text-emerald-900">
              {s.name}
              {s.zone && s.zone !== s.name ? ` — ${s.zone}` : ''}
            </button>
          ))}
          {!busy && suggestions?.key === key && suggestions.items.length === 0 && <span className="text-stone-400">ملقيتش منطقة واضحة في العنوان</span>}
          {suggestions?.key === key && suggestions.note && <span className="text-amber-800">{suggestions.note}</span>}
          {!value && (
            <button type="button" onClick={suggest} disabled={busy || !items.length} className="btn btn-sm">
              {busy ? 'بحلل العنوان…' : 'اقترح من العنوان'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
