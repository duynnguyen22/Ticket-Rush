import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { OrderStatus } from '../../generated/prisma/enums';
import { assertPayable } from './order-state';

export const ORDER_SETTLEMENT = Symbol('ORDER_SETTLEMENT');
type Tx = Prisma.TransactionClient;
interface Checkout {
  status: OrderStatus;
  userId: string;
  expiresAt: Date | null;
  totalAmount: bigint;
  currency: string;
}

export interface OrderSettlement {
  checkout(tx: Tx, id: string, buyerId: string): Promise<Checkout>;
  lock(tx: Tx, id: string): Promise<Checkout>;
  markPaid(tx: Tx, orderId: string, paidAt: Date): Promise<string | null>;
}

@Injectable()
export class OrderSettlementRepository implements OrderSettlement {
  async lock(tx: Tx, id: string): Promise<Checkout> {
    const [order] = await tx.$queryRaw<Checkout[]>`
      SELECT status, user_id AS "userId", expires_at AS "expiresAt", total_amount AS "totalAmount", currency
      FROM orders WHERE id = ${id}::uuid FOR UPDATE`;
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async checkout(tx: Tx, id: string, buyerId: string) {
    const order = await this.lock(tx, id);
    if (order.userId !== buyerId)
      throw new NotFoundException('Order not found');
    assertPayable(order);
    return order;
  }

  async markPaid(tx: Tx, orderId: string, paidAt: Date) {
    const [order] = await tx.order.updateManyAndReturn({
      where: { id: orderId, status: 'PENDING', expiresAt: { gt: paidAt } },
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
}
