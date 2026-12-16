import { Injectable } from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { OrdersRepository } from './orders.repository';
import { OrderDetails } from './orders.types';

/**
 * Buy flow. Week 3 shipped it racy on purpose (read -> check -> write with no
 * lock); Week 4 measured 900 oversells; Week 5 moved the seat claim behind
 * `SeatClaim` and compared four strategies (ADR-002). Rules: `seat-rules.ts`.
 */
@Injectable()
export class OrdersService {
  constructor(private readonly orders: OrdersRepository) {}

  placeOrder(buyer: AuthUser, seatIds: string[]): Promise<OrderDetails> {
    return this.orders.purchase(buyer.id, seatIds);
  }
}
