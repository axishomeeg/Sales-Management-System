// Shared by the bulk bar (browser) and the bulk actions (server).
import { ORDER_STATUSES, type OrderStatus } from '@/lib/constants';

/** Statuses that need no extra answer per order (a return asks about FlexShip, a postponement about the day). */
export const BULK_STATUSES: OrderStatus[] = ORDER_STATUSES.map((s) => s.value).filter((s) => !['returned', 'return_to_sender', 'postponed'].includes(s));
