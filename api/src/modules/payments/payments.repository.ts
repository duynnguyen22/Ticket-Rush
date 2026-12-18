import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ORDER_SETTLEMENT,
  type OrderSettlement,
} from '../orders/order-settlement';

interface Capture {
  paymentId: string;
  eventId: string;
  capturedAt?: string;
}

@Injectable()
export class PaymentsRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ORDER_SETTLEMENT) private readonly orders: OrderSettlement,
  ) {}

  reserve(orderId: string, buyerId: string, provider: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await this.orders.checkout(tx, orderId, buyerId);
      const pending = await tx.payment.findFirst({
        where: { orderId, status: { in: ['PENDING', 'SUCCEEDED'] } },
        select: { id: true, status: true },
      });
      if (pending) return pending;
      return tx.payment.create({
        data: {
          orderId,
          provider,
          amount: order.totalAmount,
          currency: order.currency,
        },
        select: { id: true, status: true },
      });
    });
  }

  recordSuccess(event: Capture, provider: string): Promise<boolean> {
    const { paymentId: id, eventId } = event;
    const paidAt = event.capturedAt ? new Date(event.capturedAt) : new Date();
    return this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { id, provider },
        select: { orderId: true },
      });
      if (!payment) throw new NotFoundException('Payment not found');
      await this.orders.lock(tx, payment.orderId);
      const result = await tx.payment.updateMany({
        where: { id, status: 'PENDING', providerEventId: null },
        data: { status: 'SUCCEEDED', providerEventId: eventId, paidAt },
      });
      if (result.count) return true;
      return !!(await tx.payment.findFirst({
        where: {
          id,
          status: 'SUCCEEDED',
          providerEventId: eventId,
          confirmedAt: null,
        },
        select: { id: true },
      }));
    });
  }

  review() {
    return this.prisma.payment.findMany({
      where: { needsReview: true },
      orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        orderId: true,
        provider: true,
        providerEventId: true,
        paidAt: true,
      },
    });
  }

  async claimStale(now: Date) {
    return this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE payments SET updated_at = ${now} WHERE id IN (
        SELECT id FROM payments
        WHERE status='SUCCEEDED' AND confirmed_at IS NULL AND provider_event_id IS NOT NULL
          AND updated_at < ${new Date(now.getTime() - 60_000)}
        ORDER BY updated_at, id LIMIT 100 FOR UPDATE SKIP LOCKED
      ) RETURNING id`;
  }
}
