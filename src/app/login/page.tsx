import Image from 'next/image';
import { ActionForm } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { signIn } from '@/features/auth/actions';

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm !p-8">
        <Image src="/logo.svg" alt="Axis Home" width={170} height={140} priority unoptimized className="mx-auto mb-4 h-32 w-auto" />
        <h1 className="mb-6 text-center text-sm font-semibold text-stone-500">تسجيل دخول فريق العمل</h1>
        <ActionForm action={signIn} submitLabel="دخول" className="space-y-4 [&_button]:w-full">
          <Field label="البريد الإلكتروني">
            <input name="email" type="email" required autoComplete="email" className="input" dir="ltr" />
          </Field>
          <Field label="كلمة المرور">
            <input name="password" type="password" required autoComplete="current-password" className="input" dir="ltr" />
          </Field>
        </ActionForm>
      </div>
    </div>
  );
}
