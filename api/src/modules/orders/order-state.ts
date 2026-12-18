import { ConflictException } from '@nestjs/common';
import { OrderStatus } from '../../generated/prisma/enums';

/**
 * Order state machine (Week 6): PENDING -> PAID | EXPIRED | CANCELLED.
 * Every other move is invalid: paying twice, cancelling a paid order,
 * reviving an expired one.
 */
const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: [OrderStatus.PAID, OrderStatus.EXPIRED, OrderStatus.CANCELLED],
  PAID: [],
  EXPIRED: [],
  CANCELLED: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new ConflictException(`Cannot move an order from ${from} to ${to}`);
  }
}

export function assertPayable(order: {
  status: OrderStatus;
  expiresAt: Date | null;
}): void {
  assertTransition(order.status, OrderStatus.PAID);
  if (!order.expiresAt || order.expiresAt <= new Date()) {
    throw new ConflictException('This order has expired');
  }
}
