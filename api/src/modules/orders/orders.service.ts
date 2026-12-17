import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { AppConfigService } from '../../config/app-config.service';
import { OrderStatus } from '../../generated/prisma/enums';
import { OrderLifecycleRepository } from './order-lifecycle.repository';
import { assertTransition } from './order-state';
import { OrdersRepository } from './orders.repository';
import { OrderDetails } from './orders.types';

/**
 * Checkout (Week 6): POST /orders holds the seats for HOLD_TTL_SECONDS as a
 * PENDING order; the buyer then pays (-> PAID, seats SOLD) or cancels
 * (-> CANCELLED); the hold-expiry job expires what is left (-> EXPIRED).
 * Seat locking: ADR-002. Rules: `seat-rules.ts`, `order-state.ts`.
 */
@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly lifecycle: OrderLifecycleRepository,
    private readonly config: AppConfigService,
  ) {}

  placeOrder(buyer: AuthUser, seatIds: string[]): Promise<OrderDetails> {
    const holdUntil = new Date(Date.now() + this.config.holdTtlSeconds * 1000);
    return this.orders.hold({ userId: buyer.id, seatIds, holdUntil });
  }

  async getOrder(buyer: AuthUser, orderId: string): Promise<OrderDetails> {
    const order = await this.orders.findOwned(orderId, buyer.id);
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  async pay(buyer: AuthUser, orderId: string): Promise<OrderDetails> {
    const order = await this.getOrder(buyer, orderId);
    assertTransition(order.status, OrderStatus.PAID);
    const now = new Date();
    if (order.expiresAt && order.expiresAt <= now) {
      throw new ConflictException('This order has expired');
    }
    const paid = await this.lifecycle.markPaid(orderId, now);
    if (!paid) throw new ConflictException('This order can no longer be paid');
    return this.getOrder(buyer, orderId);
  }

  async cancel(buyer: AuthUser, orderId: string): Promise<OrderDetails> {
    const order = await this.getOrder(buyer, orderId);
    assertTransition(order.status, OrderStatus.CANCELLED);
    const moved = await this.lifecycle.release(
      [orderId],
      OrderStatus.CANCELLED,
      new Date(),
    );
    if (moved === 0) {
      throw new ConflictException('This order can no longer be cancelled');
    }
    return this.getOrder(buyer, orderId);
  }

  /** Called by the hold-expiry job. Returns how many orders expired. */
  async releaseExpiredHolds(now = new Date()): Promise<number> {
    const ids = await this.lifecycle.findExpiredPendingIds(now);
    if (ids.length === 0) return 0;
    return this.lifecycle.release(ids, OrderStatus.EXPIRED, now);
  }
}
