import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { EventStatus, SeatStatus } from '../../generated/prisma/enums';
import { OrdersRepository } from './orders.repository';
import { OrderDetails, PurchasableSeat } from './orders.types';

/**
 * Naive buy flow (Week 3): read seat -> check AVAILABLE -> insert order -> mark SOLD.
 * It is racy ON PURPOSE. Phase 2 (Week 4) proves the oversell with k6, then fixes it.
 */
@Injectable()
export class OrdersService {
  constructor(private readonly orders: OrdersRepository) {}

  async placeOrder(buyer: AuthUser, seatIds: string[]): Promise<OrderDetails> {
    // 1. Read: a snapshot of the seats, with no lock held afterwards.
    const seats = await this.orders.findSeatsForPurchase(seatIds);
    // 2. Check: every seat is AVAILABLE *in that snapshot*.
    const eventId = assertPurchasable(seats, seatIds.length);
    // <-- THE RACE WINDOW: another buyer can run steps 1-2 on the same seat
    //     right now, see AVAILABLE too, and both of us reach step 3.
    // 3 + 4. Write: insert the order and mark the seats SOLD.
    return this.orders.createPaidOrder({ userId: buyer.id, eventId, seats });
  }
}

/** Returns the event id the seats belong to, or throws why they can't be bought. */
function assertPurchasable(
  seats: PurchasableSeat[],
  requested: number,
): string {
  if (seats.length !== requested) {
    throw new NotFoundException('One or more seats do not exist');
  }
  const eventIds = new Set(seats.map((seat) => seat.eventId));
  if (eventIds.size !== 1) {
    throw new BadRequestException('All seats must belong to the same event');
  }
  if (seats[0].eventStatus !== EventStatus.PUBLISHED) {
    throw new ConflictException('This event is not on sale');
  }
  if (seats.some((seat) => seat.status !== SeatStatus.AVAILABLE)) {
    throw new ConflictException('One or more seats are no longer available');
  }
  return seats[0].eventId;
}
