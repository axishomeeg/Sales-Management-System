import { Field } from '@/components/ui';

export function SupplierFields({ supplier }: { supplier?: { name?: string | null; phone?: string | null; email?: string | null; address?: string | null; notes?: string | null } }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="اسم المورد"><input name="name" required defaultValue={supplier?.name ?? ''} className="input" /></Field>
      <Field label="الهاتف"><input name="phone" inputMode="tel" dir="ltr" defaultValue={supplier?.phone ?? ''} className="input" /></Field>
      <Field label="الإيميل"><input type="email" name="email" dir="ltr" defaultValue={supplier?.email ?? ''} className="input" /></Field>
      <Field label="العنوان" className="sm:col-span-3"><input name="address" defaultValue={supplier?.address ?? ''} className="input" /></Field>
      <Field label="بيانات إضافية وملاحظات" className="sm:col-span-3"><textarea name="notes" rows={2} defaultValue={supplier?.notes ?? ''} className="input" /></Field>
    </div>
  );
}
