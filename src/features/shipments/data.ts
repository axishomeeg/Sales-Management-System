import type { SupabaseClient } from '@supabase/supabase-js';
import { RETURNED_STATUSES, type OrderStatus, type OrderType, type ShipmentStatus, type ShipmentType } from '@/lib/constants';
import { computeShipping, findRate, rateCosts, round2 } from '@/lib/pricing';
import type { Order, Shipment, ShippingRate } from '@/lib/types';

const PRIMARY_TYPE: Record<OrderType, ShipmentType> = { normal: 'delivery', exchange: 'exchange', return: 'return_pickup' };
const AUTO_RETURN_NOTE = 'تلقائي: مرتجع للمرسل';

export function shipmentStatusFromOrder(status: OrderStatus): ShipmentStatus {
  switch (status) {
    case 'shipped':
      return 'in_transit';
    case 'delivered':
      return 'delivered';
    case 'returned':
    case 'return_to_sender':
      return 'returned';
    case 'cancelled':
    case 'customer_refused':
      return 'cancelled';
    default:
      return 'pending';
  }
}

/** Order status implied by a shipment status (used when the shipment is updated from the shipments page). */
export function orderStatusFromShipment(s: ShipmentStatus, orderType: OrderType): OrderStatus | null {
  if (s === 'in_transit') return 'shipped';
  if (s === 'delivered') return 'delivered';
  if (s === 'returned') return orderType === 'normal' ? 'returned' : null;
  return null;
}

/**
 * Brings the shipment rows of an order in line with the order itself:
 *   - one main shipment (delivery / exchange / return pickup) with the carrier cost, customer charge and support,
 *   - one automatic "return to sender" shipment when a normal order is returned,
 *   - shipment status/timestamps follow the order status.
 * recalcCosts=true rebuilds the costs from the shipping-rate table valid on the order date; false keeps manual edits.
 */
export async function syncOrderShipments(
  supabase: SupabaseClient,
  orderId: string,
  opts: { recalcCosts: boolean; applyReturnPolicy?: boolean; carrierId?: string | null; governorateId?: number | null; trackingNumber?: string | null },
): Promise<string | null> {
  const { data: orderData, error: oErr } = await supabase.from('orders').select('*').eq('id', orderId).single();
  if (oErr || !orderData) return oErr?.message ?? 'الطلب غير موجود';
  const order = orderData as Order;
  const { data: shipData, error: sErr } = await supabase.from('shipments').select('*').eq('order_id', orderId);
  if (sErr) return sErr.message;
  const shipments = (shipData ?? []) as Shipment[];

  const primaryType = PRIMARY_TYPE[order.order_type];
  const primary = shipments.find((s) => s.shipment_type === primaryType) ?? shipments.find((s) => s.shipment_type !== 'return_to_sender') ?? null;
  const carrierId = opts.carrierId !== undefined ? opts.carrierId : primary?.carrier_id ?? null;
  const governorateId = opts.governorateId !== undefined ? opts.governorateId : primary?.governorate_id ?? null;
  const autoReturn = shipments.find((s) => s.shipment_type === 'return_to_sender' && s.notes === AUTO_RETURN_NOTE);

  if (!carrierId && !primary) {
    // Nothing to ship with yet: only clean up an automatic return row if the order is no longer returned.
    if (autoReturn && !RETURNED_STATUSES.includes(order.order_status)) await supabase.from('shipments').delete().eq('id', autoReturn.id);
    return null;
  }

  const [{ data: carrier }, { data: rateRows }] = await Promise.all([
    carrierId ? supabase.from('shipping_carriers').select('id,return_standalone').eq('id', carrierId).maybeSingle() : Promise.resolve({ data: null }),
    carrierId && governorateId
      ? supabase.from('shipping_rates').select('*').eq('carrier_id', carrierId).eq('governorate_id', governorateId)
      : Promise.resolve({ data: [] as ShippingRate[] }),
  ]);
  const rate = findRate((rateRows ?? []) as ShippingRate[], carrierId, governorateId, order.order_date);
  const returnedNow = RETURNED_STATUSES.includes(order.order_status);
  const standalone = Boolean(carrier?.return_standalone) && order.order_type === 'normal' && returnedNow;
  const status = shipmentStatusFromOrder(order.order_status);
  const now = new Date().toISOString();

  let costs = {
    actual_delivery_cost: primary?.actual_delivery_cost ?? 0,
    actual_exchange_cost: primary?.actual_exchange_cost ?? 0,
    actual_pickup_cost: primary?.actual_pickup_cost ?? 0,
    actual_return_cost: primary?.actual_return_cost ?? 0,
    customer_shipping_charge: primary?.customer_shipping_charge ?? 0,
    business_shipping_support: primary?.business_shipping_support ?? 0,
  };
  let snapshot: Record<string, unknown> = primary?.rate_snapshot ?? {};

  if (opts.recalcCosts || !primary) {
    const manual = order.order_type === 'normal' ? Number(order.shipping_customer_paid_amount) : Number(order.shipping_customer_charge);
    const ship = computeShipping({
      orderType: order.order_type,
      offer: (order.shipping_offer_type ?? 'cod') as 'cod' | 'free' | 'partial' | 'prepaid',
      rate,
      manualAmount: manual,
      exceptionalCost: primary?.exceptional_shipping_cost ?? null,
    });
    costs = {
      actual_delivery_cost: primaryType === 'delivery' ? ship.actual : 0,
      actual_exchange_cost: primaryType === 'exchange' ? ship.actual : 0,
      actual_pickup_cost: primaryType === 'return_pickup' ? ship.actual : 0,
      actual_return_cost: 0,
      customer_shipping_charge: ship.customerCharge,
      business_shipping_support: ship.support,
    };
    snapshot = rate ? { ...rate, computed: rateCosts(rate), snapshot_at: now } : {};
  }
  // Carriers that bill a returned parcel only at the return price: the delivery price is not charged on top.
  if (standalone && rate && (opts.recalcCosts || opts.applyReturnPolicy)) {
    costs.actual_delivery_cost = 0;
    costs.business_shipping_support = round2(0 - costs.customer_shipping_charge);
  }

  const row = {
    order_id: orderId,
    carrier_id: carrierId,
    governorate_id: governorateId,
    shipment_type: primary?.shipment_type ?? primaryType,
    shipment_status: status,
    tracking_number: opts.trackingNumber !== undefined ? opts.trackingNumber : primary?.tracking_number ?? null,
    // Shipping again after it went back to "pending" starts the 7-day clock again.
    shipped_at:
      status === 'in_transit' && primary?.shipment_status === 'pending'
        ? now
        : primary?.shipped_at ?? (['in_transit', 'delivered', 'returned'].includes(status) ? now : null),
    delivered_at: primary?.delivered_at ?? (status === 'delivered' ? now : null),
    returned_at: primary?.returned_at ?? (status === 'returned' ? now : null),
    rate_snapshot: snapshot,
    ...costs,
  };
  const res = primary ? await supabase.from('shipments').update(row).eq('id', primary.id) : await supabase.from('shipments').insert(row);
  if (res.error) return res.error.message;

  // Automatic "return to sender" shipment for returned normal orders.
  if (order.order_type === 'normal' && returnedNow && rate) {
    const retCost = rateCosts(rate).returnToSender;
    const retRow = {
      order_id: orderId,
      carrier_id: carrierId,
      governorate_id: governorateId,
      shipment_type: 'return_to_sender' as const,
      shipment_status: 'returned' as const,
      returned_at: autoReturn?.returned_at ?? now,
      actual_return_cost: retCost,
      actual_delivery_cost: 0,
      customer_shipping_charge: 0,
      business_shipping_support: retCost,
      rate_snapshot: { computed: rateCosts(rate) },
      notes: AUTO_RETURN_NOTE,
    };
    const r2 = autoReturn ? await supabase.from('shipments').update(retRow).eq('id', autoReturn.id) : await supabase.from('shipments').insert(retRow);
    if (r2.error) return r2.error.message;
  } else if (autoReturn) {
    await supabase.from('shipments').delete().eq('id', autoReturn.id);
  }
  return null;
}
