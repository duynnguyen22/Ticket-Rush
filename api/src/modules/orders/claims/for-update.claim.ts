import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import { EventStatus, SeatStatus } from '../../../generated/prisma/enums';
import { PurchasableSeat } from '../orders.types';
import { assertPurchasable, seatTaken } from '../seat-rules';
import { SeatClaim } from './seat-claim';

/** Raw row shape of the locking SELECT below. */
interface LockedSeatRow {
  id: string;
  event_id: string;
  event_status: EventStatus;
  section: string;
  row_label: string;
  seat_number: string;
  price: bigint;
  status: SeatStatus;
}

/**
 * Fix A, pessimistic: `SELECT ... FOR UPDATE` takes a row lock on each seat for
 * the rest of the transaction. A rival's SELECT on the same seat blocks until we
 * commit, then sees HELD and gets a 409. `OF s` locks only the seat rows, not
 * the joined event row, so buyers of different seats never queue behind each
 * other. `ORDER BY id` makes multi-seat orders lock in one order (no deadlocks).
 *
 * With `SKIP LOCKED` the rival's SELECT skips the locked rows instead of
 * waiting: it gets fewer rows than it asked for and fails fast with a 409.
 */
@Injectable()
export class ForUpdateClaim implements SeatClaim {
  constructor(private readonly skipLocked = false) {}

  async claim(
    tx: Prisma.TransactionClient,
    seatIds: string[],
    holdUntil: Date,
  ): Promise<PurchasableSeat[]> {
    const rows = await this.lockSeats(tx, seatIds);
    if (this.skipLocked && rows.length !== seatIds.length) throw seatTaken();
    const seats = rows.map(toPurchasableSeat);
    assertPurchasable(seats, seatIds.length);
    await tx.seat.updateMany({
      where: { id: { in: seatIds } },
      data: { status: SeatStatus.HELD, holdExpiresAt: holdUntil },
    });
    return seats;
  }

  private lockSeats(
    tx: Prisma.TransactionClient,
    seatIds: string[],
  ): Promise<LockedSeatRow[]> {
    const lock = this.skipLocked
      ? Prisma.sql`FOR UPDATE OF s SKIP LOCKED`
      : Prisma.sql`FOR UPDATE OF s`;
    return tx.$queryRaw<LockedSeatRow[]>`
      SELECT s.id, s.event_id, e.status AS event_status, s.section,
             s.row_label, s.seat_number, s.price, s.status
      FROM seats s
      JOIN events e ON e.id = s.event_id
      WHERE s.id = ANY(${seatIds}::uuid[])
      ORDER BY s.id
      ${lock}`;
  }
}

function toPurchasableSeat(row: LockedSeatRow): PurchasableSeat {
  return {
    id: row.id,
    eventId: row.event_id,
    eventStatus: row.event_status,
    section: row.section,
    rowLabel: row.row_label,
    seatNumber: row.seat_number,
    price: row.price,
    status: row.status,
  };
}
