'use client';
// Client-side form helpers around Server Actions.
import { useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from 'react';
import type { FormState } from '@/lib/form';

export function ActionForm({
  action,
  children,
  submitLabel = 'حفظ',
  className = '',
  resetOnSuccess = false,
  readOnly = false,
  successText = 'تم الحفظ بنجاح',
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  children: ReactNode;
  submitLabel?: string;
  className?: string;
  /** For "add another" forms: clear the inputs after a successful save. */
  resetOnSuccess?: boolean;
  successText?: string;
  /** Show the values without letting the user change them (no edit permission). */
  readOnly?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [, start] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <form
      ref={ref}
      action={formAction}
      onSubmit={(e) => {
        // React 19 clears a form after its action, even when it returns an error. Submit by hand to keep the input.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(() => formAction(data));
      }}
      className={className}
    >
      <fieldset disabled={readOnly} className="min-w-0">{children}</fieldset>
      <div className={readOnly ? 'hidden' : 'mt-4 flex flex-wrap items-center gap-3'}>
        <button type="submit" disabled={pending} className="btn btn-primary">
          {pending ? 'جارٍ الحفظ…' : submitLabel}
        </button>
        {state?.error && <p className="alert-error" role="alert">{state.error}</p>}
        {state?.ok && !pending && <p className="alert-ok" role="status">{successText}</p>}
      </div>
    </form>
  );
}

/** Small button that runs a server action after a confirmation dialog (delete, etc.). */
export function ConfirmButton({
  action,
  label,
  confirmText = 'هل أنت متأكد؟',
  className = 'btn btn-danger btn-sm',
}: {
  action: () => Promise<FormState | void>;
  label: string;
  confirmText?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className={className}
      onClick={() => {
        if (!window.confirm(confirmText)) return;
        start(async () => {
          const res = await action();
          if (res && 'error' in res && res.error) window.alert(res.error);
        });
      }}
    >
      {pending ? '…' : label}
    </button>
  );
}
