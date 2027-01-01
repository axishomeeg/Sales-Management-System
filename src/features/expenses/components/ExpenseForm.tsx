import { ActionForm } from '@/components/ui/forms';
import { CategoryFields } from '@/features/expenses/components/CategoryFields';
import { Field } from '@/components/ui';
import { PAYMENT_METHODS } from '@/lib/constants';
import { today } from '@/lib/format';
import type { FormState } from '@/lib/form';
import type { Expense, ExpenseCategory } from '@/lib/types';

export function ExpenseForm({
  expense,
  categories,
  action,
  preselect,
}: {
  expense?: Expense | null;
  categories: ExpenseCategory[];
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  /** Category chosen when the form opens (the "record ad money" shortcut). */
  preselect?: number;
}) {
  return (
    <ActionForm action={action} submitLabel={expense ? 'حفظ التعديلات' : 'إضافة المصروف'} className="card" resetOnSuccess={!expense}>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="التاريخ *">
          <input type="date" name="expense_date" required defaultValue={expense?.expense_date ?? today()} className="input" />
        </Field>
        <CategoryFields
          categories={categories.filter((c) => c.active || c.id === expense?.category_id)}
          category={expense?.category_id ?? preselect ?? ''}
          platform={expense?.ad_platform ?? ''}
        />
        <Field label="البيان *" className="lg:col-span-2">
          <input name="description" required defaultValue={expense?.description ?? ''} className="input" />
        </Field>
        <Field label="المبلغ *">
          <input type="number" name="amount" step="0.01" min={0} required defaultValue={expense?.amount ?? ''} className="input" />
        </Field>
        <Field label="طريقة الدفع">
          <select name="payment_method" defaultValue={expense?.payment_method ?? ''} className="input">
            <option value="">—</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="ملاحظات" className="sm:col-span-3 lg:col-span-6">
          <input name="notes" defaultValue={expense?.notes ?? ''} className="input" />
        </Field>
      </div>
    </ActionForm>
  );
}
