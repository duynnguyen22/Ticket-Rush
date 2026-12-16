import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EventStatus, SeatStatus } from '../../generated/prisma/enums';
import { PurchasableSeat } from './orders.types';

/**
 * Business rules for buying seats. Pure: every claim strategy runs them on the
 * seats it read, so the rules stay in one place while the locking differs.
 * Returns the event id the seats belong to, or throws why they can't be bought.
 */
export function assertPurchasable(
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
    throw seatTaken();
  }
  return seats[0].eventId;
}

export function seatTaken(): ConflictException {
  return new ConflictException('One or more seats are no longer available');
}
