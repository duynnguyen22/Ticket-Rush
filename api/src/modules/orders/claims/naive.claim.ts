import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { SeatStatus } from '../../../generated/prisma/enums';
import { PurchasableSeat } from '../orders.types';
import { assertPurchasable } from '../seat-rules';
import { SeatClaim } from './seat-claim';

/**
 * The Week 3 flow, kept as the baseline: plain SELECT -> check -> unconditional
 * UPDATE. Two buyers can both see AVAILABLE and both mark the seat (Week 4: 900
 * oversells out of 1,000). With the Week 5 unique index it can no longer
 * oversell, but it only finds out when the INSERT fails (P2002 -> 409).
 */
@Injectable()
export class NaiveClaim implements SeatClaim {
  async claim(
    tx: Prisma.TransactionClient,
    seatIds: string[],
    holdUntil: Date,
  ): Promise<PurchasableSeat[]> {
    const rows = await tx.seat.findMany({
      where: { id: { in: seatIds } },
      include: { event: { select: { status: true } } },
    });
    const seats = rows.map(({ event, ...seat }) => ({
      ...seat,
      eventStatus: event.status,
    }));
    assertPurchasable(seats, seatIds.length);
    await tx.seat.updateMany({
      where: { id: { in: seatIds } },
      data: { status: SeatStatus.HELD, holdExpiresAt: holdUntil },
    });
    return seats;
  }
}
