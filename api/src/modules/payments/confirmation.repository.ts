import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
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
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  confirm(id: string): Promise<Confirmation> {
    return this.prisma.$transaction(async (tx) => {
      const [claimed] = await tx.payment.updateManyAndReturn({
        where: { id, status: 'PENDING', providerEventId: { not: null } },
        data: { status: 'SUCCEEDED', paidAt: new Date() },
        select: { orderId: true },
      });
      if (!claimed) return replay(tx, id);

      const { orderId } = claimed;
      const eventId = await sellHeldSeats(tx, orderId);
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

async function sellHeldSeats(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<string | null> {
  const [order] = await tx.order.updateManyAndReturn({
    where: { id: orderId, status: 'PENDING', expiresAt: { gt: new Date() } },
    data: { status: 'PAID' },
    select: { eventId: true },
  });
  if (!order) return null;
  const items = await tx.orderItem.count({ where: { orderId } });
  const sold = await tx.seat.updateMany({
    where: {
      status: 'HELD',
      orderItems: { some: { orderId, releasedAt: null } },
    },
    data: { status: 'SOLD', holdExpiresAt: null },
  });
  if (!items || sold.count !== items)
    throw new Error(`Broken hold for order ${orderId}`);
  return order.eventId;
}
