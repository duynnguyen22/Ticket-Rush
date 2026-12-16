import { Prisma } from '../../../generated/prisma/client';
import { PurchasableSeat } from '../orders.types';

export const SEAT_CLAIM = Symbol('SEAT_CLAIM');

/**
 * One way of taking seats off the market inside a purchase transaction.
 *
 * Contract: on success the returned seats are SOLD for `tx` and no other
 * committed transaction can have sold them; otherwise it throws (409 when a
 * seat is taken, 404 / 400 for bad input) and the caller rolls `tx` back.
 */
export interface SeatClaim {
  claim(
    tx: Prisma.TransactionClient,
    seatIds: string[],
  ): Promise<PurchasableSeat[]>;
}
