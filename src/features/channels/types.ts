// Online stores that can send orders in. Plain module: used by server and browser code.
export const CHANNELS = [
  { provider: 'shopify', label: 'شوبيفاي (Shopify)' },
  { provider: 'easyorders', label: 'إيزي أوردر (EasyOrders)' },
] as const;

export type ChannelProvider = (typeof CHANNELS)[number]['provider'];

export const isChannel = (v: string): v is ChannelProvider => CHANNELS.some((c) => c.provider === v);
export const channelLabel = (v: string) => CHANNELS.find((c) => c.provider === v)?.label ?? v;

/** One line as the store sent it. */
export type InboundItem = { sku: string; name: string; variant: string; quantity: number; price: number };

/** A store order in one shape, whatever the store. */
export type InboundPayload = {
  external_id: string;
  external_number: string;
  full_name: string;
  phone: string;
  governorate: string;
  city: string;
  address: string;
  note: string;
  items: InboundItem[];
  total: number | null;
  shipping: number | null;
  discount: number;
  paid: boolean;
};
