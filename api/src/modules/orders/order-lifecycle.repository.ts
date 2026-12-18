import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { OrderStatus, SeatStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';

const CALLBACK_GRACE_MS = 600_000;

function releasable(now: Date): Prisma.OrderWhereInput {
  return {
    status: OrderStatus.PENDING,
    payments: { none: { status: 'SUCCEEDED', confirmedAt: null } },
    OR: [
      { payments: { none: { status: 'PENDING' } } },
      { expiresAt: { lte: new Date(now.getTime() - CALLBACK_GRACE_MS) } },
    ],
  };
}

type ReleaseStatus = typeof OrderStatus.EXPIRED | typeof OrderStatus.CANCELLED;

/**
 * Moves orders out of PENDING. Every write is conditional on the current
 * status, so two callers (a buyer paying, the expiry job) can never both win.
 */
@Injectable()
export class OrderLifecycleRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * PENDING -> EXPIRED | CANCELLED for the orders that are still PENDING; their
   * items are released (so the seat can get a new active ticket) and their seats
   * go back to AVAILABLE. Returns one event id per moved order.
   */
  release(orderIds: string[], to: ReleaseStatus, now: Date): Promise<string[]> {
    return this.prisma.$transaction(async (tx) => {
      // Wait for starts and callbacks, then read their commits in a fresh statement.
      await tx.$queryRaw`SELECT id FROM orders WHERE id IN (${Prisma.join(orderIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
      const moved = await tx.order.updateManyAndReturn({
        where: {
          id: { in: orderIds },
          ...releasable(now),
          ...(to === 'EXPIRED' ? { expiresAt: { lte: now } } : {}),
        },
        data: { status: to },
        select: { id: true, eventId: true },
      });
      const ids = moved.map((order) => order.id);
      if (ids.length === 0) return [];
      await tx.seat.updateMany({
        where: {
          status: SeatStatus.HELD,
          orderItems: { some: { orderId: { in: ids }, releasedAt: null } },
        },
        data: { status: SeatStatus.AVAILABLE, holdExpiresAt: null },
      });
      await tx.orderItem.updateMany({
        where: { orderId: { in: ids }, releasedAt: null },
        data: { releasedAt: now },
      });
      return moved.map((order) => order.eventId);
    });
  }

  async findExpiredPendingIds(now: Date, limit = 500): Promise<string[]> {
    const rows = await this.prisma.order.findMany({
      where: { ...releasable(now), expiresAt: { lte: now } },
      select: { id: true },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => row.id);
  }
}
