// The address other services (the store, WhatsApp) should call. On Vercel the long per-deployment
// addresses ask for a Vercel login, so a webhook sent there never reaches the system. The project's
// production domain is public.
export function publicOrigin(headers: Pick<Headers, 'get'>, env: Record<string, string | undefined> = process.env): string {
  if (env.VERCEL_ENV === 'production' && env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? '';
  return `${headers.get('x-forwarded-proto') ?? 'https'}://${host}`;
}

export const isPreviewDeployment = (env: Record<string, string | undefined> = process.env) => env.VERCEL_ENV === 'preview';
