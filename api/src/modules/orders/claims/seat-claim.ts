import { Prisma } from '../../../generated/prisma/client';
import { PurchasableSeat } from '../orders.types';

export const SEAT_CLAIM = Symbol('SEAT_CLAIM');

/**
 * One way of taking seats off the market inside a purchase transaction.
 *
 * Contract: on success the returned seats are HELD until `holdUntil` for `tx`
 * and no other committed transaction can hold or have sold them; otherwise it
 * throws (409 when a seat is taken, 404 / 400 for bad input) and the caller
 * rolls `tx` back. Only AVAILABLE seats can be claimed; the hold-expiry job
 * turns lapsed holds back into AVAILABLE.
 */
export interface SeatClaim {
  claim(
    tx: Prisma.TransactionClient,
    seatIds: string[],
    holdUntil: Date,
  ): Promise<PurchasableSeat[]>;
}
