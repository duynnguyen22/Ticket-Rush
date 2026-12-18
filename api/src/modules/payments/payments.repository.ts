import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { OrderStatus, PaymentStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { assertPayable } from '../orders/order-state';

interface Checkout {
  status: OrderStatus;
  expiresAt: Date | null;
  totalAmount: bigint;
  currency: string;
}

@Injectable()
export class PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Serialize double clicks with concurrent cancel, expiry and confirmation. */
  reserve(orderId: string, buyerId: string, provider: string) {
    return this.prisma.$transaction(async (tx) => {
      const order = await lockCheckout(tx, orderId, buyerId);
      assertPayable(order);
      const pending = await tx.payment.findFirst({
        where: { orderId, status: PaymentStatus.PENDING },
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

  /** A retry can repair a crash after the database write but before Queue.add. */
  async recordSuccess(
    id: string,
    eventId: string,
    provider: string,
  ): Promise<boolean> {
    const { count } = await this.prisma.payment.updateMany({
      where: {
        id,
        provider,
        providerEventId: null,
        status: PaymentStatus.PENDING,
      },
      data: { providerEventId: eventId },
    });
    if (count) return true;

    const payment = await this.prisma.payment.findFirst({
      where: { id, provider },
      select: { providerEventId: true, status: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return (
      payment.providerEventId === eventId &&
      payment.status === PaymentStatus.PENDING
    );
  }
}

async function lockCheckout(
  tx: Prisma.TransactionClient,
  id: string,
  buyerId: string,
): Promise<Checkout> {
  const [order] = await tx.$queryRaw<Checkout[]>`
    SELECT status, expires_at AS "expiresAt", total_amount AS "totalAmount", currency
    FROM orders WHERE id = ${id}::uuid AND user_id = ${buyerId}::uuid FOR UPDATE`;
  if (!order) throw new NotFoundException('Order not found');
  return order;
}
