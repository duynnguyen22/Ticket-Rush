import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EventStatus, SeatStatus } from '../../generated/prisma/enums';
import { PurchasableSeat } from './orders.types';
import { assertPurchasable } from './seat-rules';

function seat(
  id: string,
  overrides: Partial<PurchasableSeat> = {},
): PurchasableSeat {
  return {
    id,
    eventId: 'event-1',
    eventStatus: EventStatus.PUBLISHED,
    section: 'A',
    rowLabel: '1',
    seatNumber: id,
    price: 500_000n,
    status: SeatStatus.AVAILABLE,
    ...overrides,
  };
}

describe('assertPurchasable', () => {
  it('returns the event id when every seat is available and published', () => {
    expect(assertPurchasable([seat('s1'), seat('s2')], 2)).toBe('event-1');
  });

  it('rejects missing seats with 404', () => {
    expect(() => assertPurchasable([seat('s1')], 2)).toThrow(NotFoundException);
  });

  it('rejects seats from two different events', () => {
    expect(() =>
      assertPurchasable([seat('s1'), seat('x1', { eventId: 'event-2' })], 2),
    ).toThrow(BadRequestException);
  });

  it('rejects seats of an event that is not published', () => {
    expect(() =>
      assertPurchasable([seat('d1', { eventStatus: EventStatus.DRAFT })], 1),
    ).toThrow('This event is not on sale');
  });

  it('rejects a seat that is already sold', () => {
    expect(() =>
      assertPurchasable([seat('s1', { status: SeatStatus.SOLD })], 1),
    ).toThrow(ConflictException);
  });
});
