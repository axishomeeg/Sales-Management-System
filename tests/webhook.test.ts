import { describe, expect, it } from 'vitest';
import { normalizeStoreOrder, unreadableFields } from '@/features/channels/normalize';
import { isPreviewDeployment, publicOrigin } from '@/lib/public-origin';

const deployment = new Headers({ host: 'axis-home-abc123-team.vercel.app' });

describe('webhook address shown in settings', () => {
  it('uses the production domain even when the system is opened from a deployment address', () => {
    const env = { VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'axis-home.vercel.app' };
    expect(publicOrigin(deployment, env)).toBe('https://axis-home.vercel.app');
    expect(isPreviewDeployment(env)).toBe(false);
  });
  it('keeps the visited host elsewhere, and flags a preview', () => {
    const env = { VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'axis-home.vercel.app' };
    expect(publicOrigin(deployment, env)).toBe('https://axis-home-abc123-team.vercel.app');
    expect(isPreviewDeployment(env)).toBe(true);
    expect(publicOrigin(new Headers({ host: 'localhost:3000', 'x-forwarded-proto': 'http' }), {})).toBe('http://localhost:3000');
  });
});

describe('EasyOrders messages', () => {
  const order = { id: 'abcdef12-0000', full_name: 'Test', phone: '01000000000', government: 'القاهرة', address: 'x', cart_items: [{ price: 10, quantity: 1, product: { name: 'P' } }] };

  it('keeps an order whose variant block has an unexpected shape', () => {
    const odd = { ...order, cart_items: [{ ...order.cart_items[0], variant: { variation_props: 'black' } }] };
    expect(normalizeStoreOrder('easyorders', odd)?.items[0]).toMatchObject({ name: 'P', variant: '', quantity: 1 });
  });
  it('names the fields that stopped a message being read, without values', () => {
    expect(unreadableFields('easyorders', { ...order, cart_items: [] })).toBe('cart_items');
    expect(unreadableFields('easyorders', { event_type: 'order-status-update', order_id: '1' })).toBe('event order-status-update');
  });
});
