import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ORDER_SETTLEMENT,
  type OrderSettlement,
} from '../orders/order-settlement';
import { OutboxWriter } from '../outbox/outbox.writer';

export interface Confirmation {
  orderId: string;
  eventId: string | null;
  needsReview: boolean;
  replay: boolean;
}

@Injectable()
export class ConfirmationRepository {
  constructor(
    @Inject(ORDER_SETTLEMENT) private readonly orders: OrderSettlement,
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  confirm(id: string): Promise<Confirmation> {
    return this.prisma.$transaction(async (tx) => {
      const [claimed] = await tx.payment.updateManyAndReturn({
        where: {
          id,
          status: 'SUCCEEDED',
          providerEventId: { not: null },
          confirmedAt: null,
        },
        data: { confirmedAt: new Date() },
        select: { orderId: true, paidAt: true },
      });
      if (!claimed) return replay(tx, id);

      const { orderId } = claimed;
      if (!claimed.paidAt) throw new Error('Missing capture timestamp');
      const eventId = await this.orders.markPaid(tx, orderId, claimed.paidAt);
      if (eventId) {
        await this.outbox.orderPaid(tx, orderId);
      } else {
        await tx.payment.update({ where: { id }, data: { needsReview: true } });
      }
      return { orderId, eventId, needsReview: !eventId, replay: false };
    });
  }
}

async function replay(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<Confirmation> {
  const payment = await tx.payment.findFirstOrThrow({
    where: { id, status: 'SUCCEEDED', providerEventId: { not: null } },
    select: {
      orderId: true,
      needsReview: true,
      order: { select: { eventId: true } },
    },
  });
  return {
    orderId: payment.orderId,
    needsReview: payment.needsReview,
    eventId: payment.order.eventId,
    replay: true,
  };
}
