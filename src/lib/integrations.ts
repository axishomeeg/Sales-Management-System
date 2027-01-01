import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret } from '@/lib/crypto';

export type Provider = 'bosta' | 'ai';

export const PACKAGE_TYPES = [
  { value: 'Small', label: 'صغير' },
  { value: 'Medium', label: 'متوسط' },
  { value: 'Large', label: 'كبير' },
  { value: 'Light Bulky', label: 'ضخم خفيف' },
  { value: 'Heavy Bulky', label: 'ضخم ثقيل' },
] as const;

export const DEFAULT_AI_MODEL = 'claude-haiku-5-5';

export type IntegrationConfig = {
  package_type?: string;
  business_location_id?: string;
  carrier_id?: string;
  model?: string;
  synced_at?: string;
  /** Defaults for orders that don't choose for themselves. */
  allow_open?: boolean;
  flex_fee?: boolean;
};

export type Integration = { hasKey: boolean; hint: string | null; config: IntegrationConfig; secretEnc: string | null };

export async function getIntegration(supabase: SupabaseClient, provider: Provider): Promise<Integration> {
  const { data } = await supabase.from('integration_settings').select('secret_enc,secret_hint,config').eq('provider', provider).maybeSingle();
  return {
    hasKey: Boolean(data?.secret_enc),
    hint: data?.secret_hint ?? null,
    config: (data?.config ?? {}) as IntegrationConfig,
    secretEnc: data?.secret_enc ?? null,
  };
}

/** The plain key, or a message staff can act on. */
export function readKey(integration: Integration, provider: Provider): { key: string } | { error: string } {
  if (!integration.secretEnc) return { error: provider === 'bosta' ? 'مفتاح بوسطة مش محفوظ، ضيفه من صفحة إعدادات الربط' : 'مفتاح الذكاء الاصطناعي مش محفوظ' };
  try {
    return { key: decryptSecret(integration.secretEnc, provider) };
  } catch (e) {
    if (e instanceof Error && e.message === 'SETTINGS_ENCRYPTION_KEY_MISSING') return { error: 'متغير SETTINGS_ENCRYPTION_KEY مش موجود على السيرفر (Vercel)' };
    return { error: 'تعذر فك تشفير المفتاح المحفوظ (يبدو أن SETTINGS_ENCRYPTION_KEY اتغير). احفظ المفتاح من جديد' };
  }
}
