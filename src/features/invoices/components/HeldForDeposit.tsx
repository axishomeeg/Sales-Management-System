import Link from 'next/link';
import { depositDue } from '@/lib/order-flow';
import { money } from '@/lib/format';

/** Orders left out of a print job because their deposit is not recorded yet. */
export function HeldForDeposit({ orders }: { orders: { id: string; order_number: string; deposit_required?: number | string | null; deposit_amount: number | string }[] }) {
  if (!orders.length) return null;
  return (
    <p className="alert-warn no-print">
      مش هتتطبع لحد ما يتسجل العربون:{' '}
      {orders.map((o) => (
        <Link key={o.id} href={`/orders/${o.id}#deposit`} className="me-3" dir="ltr">
          {o.order_number} ({money(depositDue(o))})
        </Link>
      ))}
    </p>
  );
}
