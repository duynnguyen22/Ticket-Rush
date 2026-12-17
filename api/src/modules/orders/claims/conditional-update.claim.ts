import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { SeatStatus } from '../../../generated/prisma/enums';
import { PurchasableSeat } from '../orders.types';
import { assertPurchasable, seatTaken } from '../seat-rules';
import { SeatClaim } from './seat-claim';

/**
 * Fix B, optimistic: no lock is held while reading. The write itself is the
 * check: `UPDATE seats SET status = 'HELD' WHERE id IN (...) AND status =
 * 'AVAILABLE' RETURNING *`. Postgres applies concurrent UPDATEs to one row one
 * after another and re-checks the WHERE clause on the latest version, so only
 * the first buyer's UPDATE matches. Anyone who updated fewer rows than asked
 * lost the race: throw, and the transaction rolls the partial update back.
 */
@Injectable()
export class ConditionalUpdateClaim implements SeatClaim {
  async claim(
    tx: Prisma.TransactionClient,
    seatIds: string[],
    holdUntil: Date,
  ): Promise<PurchasableSeat[]> {
    const rows = await tx.seat.updateManyAndReturn({
      where: { id: { in: seatIds }, status: SeatStatus.AVAILABLE },
      data: { status: SeatStatus.HELD, holdExpiresAt: holdUntil },
      include: { event: { select: { status: true } } },
    });
    if (rows.length !== seatIds.length) throw await explainMiss(tx, seatIds);
    const seats = rows.map(({ event, ...seat }) => ({
      ...seat,
      status: SeatStatus.AVAILABLE, // what we saw when we claimed it
      eventStatus: event.status,
    }));
    assertPurchasable(seats, seatIds.length);
    return seats;
  }
}

/** The UPDATE missed a row: tell the buyer whether the seat is unknown or taken. */
async function explainMiss(
  tx: Prisma.TransactionClient,
  seatIds: string[],
): Promise<Error> {
  const existing = await tx.seat.count({ where: { id: { in: seatIds } } });
  if (existing === seatIds.length) return seatTaken();
  try {
    assertPurchasable([], seatIds.length);
    return seatTaken();
  } catch (error) {
    return error as Error;
  }
}
