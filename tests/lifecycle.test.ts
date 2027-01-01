import { describe, expect, it } from 'vitest';
import { flexAnswerSchema, needsFlexAnswer } from '@/lib/flex';
import { isPublicAddress } from '@/lib/safe-fetch';
import { decideScan, trackingCandidates } from '@/features/scan/match';

describe('reading the AWB', () => {
  it('takes the number from plain text, a link or Arabic digits', () => {
    expect(trackingCandidates('12345678\n')).toEqual(['12345678']);
    expect(trackingCandidates('https://bosta.co/tracking-shipment/?track_num=12345678')).toEqual(['12345678']);
    expect(trackingCandidates('١٢٣٤٥٦٧٨')).toEqual(['12345678']);
    expect(trackingCandidates('AX-1')).toEqual([]);
  });
});

describe('what a scan does', () => {
  const o = (order_status: Parameters<typeof decideScan>[0]['order_status'], order_type: 'normal' | 'exchange' | 'return' = 'normal', flex_paid: boolean | null = null) => ({ order_status, order_type, flex_paid });
  it('ships only what is being prepared', () => {
    expect(decideScan(o('preparing'), 'ship')).toMatchObject({ do: 'set', status: 'shipped' });
    expect(decideScan(o('shipped'), 'ship').do).toBe('info');
    for (const s of ['new', 'confirmed', 'delivered', 'cancelled'] as const) expect(decideScan(o(s), 'ship').do).toBe('refuse');
    expect(decideScan(o('preparing', 'return'), 'ship').do).toBe('refuse');
  });
  it('a returned parcel asks about FlexShip first, once', () => {
    expect(decideScan(o('shipped'), 'return').do).toBe('ask_flex');
    expect(decideScan(o('shipped'), 'return', { flexGiven: true })).toMatchObject({ do: 'set', status: 'returned' });
    expect(decideScan(o('return_to_sender', 'normal', false), 'return')).toMatchObject({ do: 'set', status: 'returned' });
    expect(decideScan(o('returned', 'normal', true), 'return').do).toBe('info');
    expect(decideScan(o('delivered'), 'return').do).toBe('refuse');
    expect(decideScan(o('preparing'), 'return').do).toBe('refuse');
  });
  it('exchange: asks which item came back', () => {
    const back = { pending: 1, total: 1 };
    expect(decideScan(o('shipped', 'exchange'), 'return')).toMatchObject({ do: 'ask_exchange', delivered: false });
    expect(decideScan(o('shipped', 'exchange'), 'return', { exchange: 'good' }, back)).toMatchObject({ do: 'set', status: 'delivered', receive: 'good' });
    expect(decideScan(o('shipped', 'exchange'), 'return', { exchange: 'refused' }, back)).toMatchObject({ do: 'set', status: 'returned' });
    expect(decideScan(o('delivered', 'exchange'), 'return', {}, back)).toMatchObject({ do: 'ask_exchange', delivered: true });
    expect(decideScan(o('delivered', 'exchange'), 'return', { exchange: 'damaged' }, back)).toMatchObject({ do: 'receive', condition: 'damaged' });
    expect(decideScan(o('delivered', 'exchange'), 'return', {}, { pending: 0, total: 1 }).do).toBe('info');
    expect(decideScan(o('delivered', 'exchange'), 'return').do).toBe('info');
  });
  it('a return order is received without any question', () => {
    expect(decideScan(o('shipped', 'return'), 'return')).toMatchObject({ do: 'set', status: 'returned' });
    expect(decideScan(o('new', 'return'), 'return').do).toBe('refuse');
  });
});

describe('FlexShip answer', () => {
  it('needs an amount when paid', () => {
    expect(flexAnswerSchema.safeParse({ paid: true, amount: 0 }).success).toBe(false);
    expect(flexAnswerSchema.safeParse({ paid: false, amount: 0 }).success).toBe(true);
    expect(needsFlexAnswer({ order_type: 'normal', flex_paid: null }, 'return_to_sender')).toBe(true);
    expect(needsFlexAnswer({ order_type: 'exchange' }, 'returned')).toBe(false);
  });
});

describe('product image address', () => {
  it('only public addresses are downloaded', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPublicAddress(ip)).toBe(false);
    for (const ip of ['8.8.8.8', '104.16.0.1', '2606:4700::1111']) expect(isPublicAddress(ip)).toBe(true);
  });
});
