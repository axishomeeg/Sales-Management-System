'use client';
import { useState } from 'react';
import { ActionForm } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { EXTRA_PERMS, MODULES, ROLE_PRESETS } from '@/lib/permissions';
import type { FormState } from '@/lib/form';

export type StaffRow = { user_id: string; email: string | null; full_name: string | null; is_admin: boolean; active: boolean; permissions: string[] };

export function StaffForm({ member, action }: { member?: StaffRow; action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  const [perms, setPerms] = useState<string[]>(member?.permissions ?? []);
  const [admin, setAdmin] = useState(member?.is_admin ?? false);
  const [active, setActive] = useState(member?.active ?? true);
  const has = (p: string) => perms.includes(p);
  const toggle = (p: string, on: boolean) =>
    setPerms((s) => {
      const next = new Set(s);
      if (on) next.add(p);
      else next.delete(p);
      // "edit" always includes "view".
      if (on && p.endsWith('.edit')) next.add(p.replace('.edit', '.view'));
      if (!on && p.endsWith('.view')) next.delete(p.replace('.view', '.edit'));
      return [...next];
    });
  const preset = (list: string[]) => {
    setAdmin(false);
    setPerms([...new Set([...list, ...list.filter((p) => p.endsWith('.edit')).map((p) => p.replace('.edit', '.view'))])]);
  };
  const check = (name: string, value: string, label?: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} value={value} checked={has(value)} onChange={(e) => toggle(value, e.target.checked)} className="h-4 w-4 accent-[#231f20]" />
      {label}
    </label>
  );

  return (
    <ActionForm action={action} submitLabel={member ? 'حفظ الصلاحيات' : 'إضافة للفريق'}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="البريد الإلكتروني *" hint={member ? undefined : 'نفس البريد الذي أنشأته في Supabase'}>
          <input name="email" type="email" required readOnly={Boolean(member)} defaultValue={member?.email ?? ''} className="input read-only:bg-stone-100" dir="ltr" />
        </Field>
        <Field label="الاسم">
          <input name="full_name" defaultValue={member?.full_name ?? ''} className="input" />
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="is_admin" checked={admin} onChange={(e) => setAdmin(e.target.checked)} className="h-4 w-4 accent-[#231f20]" />
          مدير النظام (كل الصلاحيات وإدارة الفريق)
        </label>
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="active" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[#231f20]" />
          الحساب مفعّل
        </label>
      </div>
      {/* Kept mounted so a temporary "admin" tick does not lose the chosen boxes. */}
      <div className={admin ? 'hidden' : 'mt-4'}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-stone-500">ابدأ من دور جاهز:</span>
          {ROLE_PRESETS.map((r) => (
            <button key={r.label} type="button" onClick={() => preset(r.perms)} className="btn btn-sm">
              {r.label}
            </button>
          ))}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>القسم</th>
                <th>عرض</th>
                <th>إضافة وتعديل</th>
              </tr>
            </thead>
            <tbody>
              {MODULES.map((m) => (
                <tr key={m.key}>
                  <td className="font-semibold">{m.label}</td>
                  <td>{check('perm', `${m.key}.view`)}</td>
                  <td>{check('perm', `${m.key}.edit`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-6">
          {EXTRA_PERMS.map((p) => (
            <div key={p.key}>{check('perm', p.key, p.label)}</div>
          ))}
        </div>
      </div>
    </ActionForm>
  );
}
