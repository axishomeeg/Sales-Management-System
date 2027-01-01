import { describe, expect, it } from 'vitest';
import { buildDelivery } from '@/lib/bosta/payload';
import { depositDue, isHeldForDeposit, needsSettlement, returnStage, settlement } from '@/lib/order-flow';
import { orderNumberIn, trackingCandidates } from '@/features/scan/match';

describe('deposit', () => {
  const o = (order_status: string, deposit_required: number, deposit_amount: number) => ({ order_status, deposit_required, deposit_amount });
  it('holds printing and sending until it is received', () => {
    expect(depositDue(o('awaiting_payment', 500, 200))).toBe(300);
    expect(isHeldForDeposit(o('awaiting_payment', 500, 200))).toBe(true);
    expect(isHeldForDeposit(o('confirmed', 500, 500))).toBe(false);
    expect(isHeldForDeposit(o('confirmed', 0, 0))).toBe(false);
    expect(isHeldForDeposit(o('delivered', 500, 0))).toBe(false);
  });
  it('asks to settle money held on an order that will not go through', () => {
    expect(needsSettlement(o('cancelled', 500, 500))).toBe(true);
    expect(needsSettlement(o('return_to_sender', 500, 120))).toBe(true);
    expect(needsSettlement(o('delivered', 500, 500))).toBe(false);
    expect(needsSettlement(o('cancelled', 500, 0))).toBe(false);
  });
  it('keeps shipping only when the customer refused after dispatch', () => {
    expect(settlement(500, 'customer_after_ship', 80, 50)).toEqual({ deduction: 130, refund: 370 });
    expect(settlement(100, 'customer_after_ship', 80, 50)).toEqual({ deduction: 100, refund: 0 });
    for (const reason of ['company_cancel', 'unavailable', 'customer_before_ship', 'defect', 'company_error'] as const) {
      expect(settlement(500, reason, 80, 50)).toEqual({ deduction: 0, refund: 500 });
    }
  });
});

describe('exchange and return stages', () => {
  it('says where the operation stands without new statuses', () => {
    expect(returnStage({ order_type: 'return', order_status: 'preparing' })).toBe('في انتظار استلام المندوب من العميل');
    expect(returnStage({ order_type: 'return', order_status: 'returned' })).toBe('اتستلم في المخزن');
    expect(returnStage({ order_type: 'exchange', order_status: 'delivered' }, { pending: 1, received: 0 })).toContain('القديمة لسه ما وصلتش');
    expect(returnStage({ order_type: 'exchange', order_status: 'delivered' }, { pending: 0, received: 1 })).toContain('وصلت المخزن');
  });
});

describe("Bosta's exchange waybill", () => {
  // The QR on their label is a routing prefix and the 10-digit tracking number (made-up digits here).
  it('reads the tracking number and does not mistake it for an order number', () => {
    expect(trackingCandidates('G-03-1234567890')).toEqual(['1234567890']);
    expect(orderNumberIn('G-03-1234567890')).toBeNull();
  });
});

describe('what Bosta is told about an exchange', () => {
  it('names the first order and what has to come back', () => {
    const built = buildDelivery({
      order: {
        order_number: 'AX26-12-002', order_type: 'exchange', order_status: 'confirmed', courier_note: null, allow_open: false, flex_fee: false,
        original_tracking: null, courier_cash: null, return_description: null, return_count: null,
        shipping_offer_type: 'cod', shipping_customer_charge: 60, shipping_customer_paid_amount: 0,
      },
      remaining: 60,
      customer: { full_name: 'عميل تجربة', primary_phone: '01000000000', secondary_phone: null, address: '10 شارع التجربة' },
      governorateId: 1,
      district: { id: 'd', zone_id: null, drop_off: true, city_name: 'Cairo', city_governorate_id: 1 },
      items: [{ sku: 'NEW', name: 'جديد', quantity: 1 }],
      original: { tracking: '1234567890', items: [{ sku: 'OLD', name: 'قديم', quantity: 2 }] },
      originalNumber: 'AX26-12-001',
      config: {},
    });
    if ('error' in built) throw new Error(built.error);
    expect(built.payload.type).toBe(30);
    expect(built.payload.notes).toContain('AX26-12-001');
    expect(built.payload.returnSpecs).toMatchObject({ packageDetails: { itemsCount: 2, description: 'OLD × 2 (قديم)' } });
  });
});
