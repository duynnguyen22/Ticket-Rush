import { Injectable } from '@nestjs/common';
import { OrderStatus, SeatStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';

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
      const moved = await tx.order.updateManyAndReturn({
        where: { id: { in: orderIds }, status: OrderStatus.PENDING },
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
      where: { status: OrderStatus.PENDING, expiresAt: { lte: now } },
      select: { id: true },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
    return rows.map((row) => row.id);
  }
}
