// Words and shapes of the conversations section. Safe on both server and client.
export const PROVIDERS = [
  { provider: 'whatsapp', label: 'واتساب (Meta أو مزود خدمة بنفس الشكل)' },
  { provider: 'easyconfirm', label: 'EasyConfirm' },
  { provider: 'generic', label: 'ربط عام (مزود تاني أو أداة وسيطة)' },
] as const;
export type Provider = (typeof PROVIDERS)[number]['provider'];
export const isProvider = (v: string): v is Provider => PROVIDERS.some((p) => p.provider === v);

export const WA_VENDORS = [
  { value: 'meta', label: 'Meta Cloud API (مباشرة)' },
  { value: '360dialog', label: '360dialog' },
] as const;
export type WaVendor = (typeof WA_VENDORS)[number]['value'];

export const MESSAGE_STATUS: Record<string, { mark: string; label: string }> = {
  logged: { mark: '•', label: 'مسجلة (الإرسال والتسليم مش متتبعين)' },
  queued: { mark: '…', label: 'في الانتظار' },
  sent: { mark: '✓', label: 'اتبعتت' },
  delivered: { mark: '✓✓', label: 'وصلت' },
  read: { mark: '✓✓', label: 'اتقرت' },
  failed: { mark: '✗', label: 'فشلت' },
  received: { mark: '', label: 'وصلت من العميل' },
};

export const MESSAGE_SOURCES: Record<string, string> = {
  manual: 'تسجيل يدوي',
  system: 'من السيستم',
  whatsapp: 'واتساب',
  business_app: 'من موبايل الشركة',
  easyconfirm: 'EasyConfirm',
  generic: 'ربط عام',
};

export const KIND_LABELS: Record<string, string> = {
  image: 'صورة',
  document: 'ملف',
  audio: 'رسالة صوتية',
  video: 'فيديو',
  sticker: 'ملصق',
  location: 'موقع',
  contact: 'جهة اتصال',
};

export type Message = {
  id: string;
  conversation_id: string;
  order_id: string | null;
  direction: 'in' | 'out' | 'internal';
  kind: string;
  body: string | null;
  content_known: boolean;
  template_name: string | null;
  media_id: string | null;
  media_name: string | null;
  status: string | null;
  error: string | null;
  source: string;
  provider_message_id: string | null;
  external_ref: string | null;
  sent_at: string;
  user_name: string | null;
};

export type Template = { id: string; title: string; body: string; provider_name: string | null; language: string; active: boolean; position: number };

/** What arrives from a connection, brought to one shape for the database (see wa_ingest). */
export type InboundEvent =
  | {
      type: 'message';
      direction: 'in' | 'out';
      phone: string;
      name?: string;
      kind: string;
      body?: string;
      ref?: string;
      external_ref?: string;
      at?: string;
      order_ref?: string;
      template_name?: string;
      template_language?: string;
      variables?: Record<string, string>;
      media_id?: string;
      media_mime?: string;
      media_name?: string;
      source?: string;
    }
  | { type: 'status'; ref?: string; external_ref?: string; phone: string; status: string; at?: string; error?: string; template_name?: string; template_language?: string }
  | { type: 'order'; event: string; order_ref: string; order_id_external?: string; phone: string; name?: string; action?: 'approved' | 'canceled'; reason?: string; at?: string };
