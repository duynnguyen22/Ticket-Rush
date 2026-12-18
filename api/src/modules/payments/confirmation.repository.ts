import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface Confirmation {
  orderId: string;
  needsReview: boolean;
  replay: boolean;
}

@Injectable()
export class ConfirmationRepository {
  constructor(private readonly prisma: PrismaService) {}

  confirm(id: string): Promise<Confirmation> {
    return this.prisma.$transaction(async (tx) => {
      const [claimed] = await tx.payment.updateManyAndReturn({
        where: { id, status: 'PENDING', providerEventId: { not: null } },
        data: { status: 'SUCCEEDED', paidAt: new Date() },
        select: { orderId: true },
      });
      if (!claimed) return replay(tx, id);

      const { orderId } = claimed;
      const sold = await sellHeldSeats(tx, orderId);
      if (!sold) {
        await tx.payment.update({ where: { id }, data: { needsReview: true } });
      }
      return { orderId, needsReview: !sold, replay: false };
    });
  }
}

async function replay(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<Confirmation> {
  const payment = await tx.payment.findFirstOrThrow({
    where: { id, status: 'SUCCEEDED', providerEventId: { not: null } },
    select: { orderId: true, needsReview: true },
  });
  return { ...payment, replay: true };
}

async function sellHeldSeats(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<boolean> {
  const { count } = await tx.order.updateMany({
    where: { id: orderId, status: 'PENDING', expiresAt: { gt: new Date() } },
    data: { status: 'PAID' },
  });
  if (!count) return false;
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
  return true;
}
