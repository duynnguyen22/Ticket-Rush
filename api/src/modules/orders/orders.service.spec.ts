import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import {
  EventStatus,
  OrderStatus,
  SeatStatus,
  UserRole,
} from '../../generated/prisma/enums';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';
import { NewPaidOrder, OrderDetails, PurchasableSeat } from './orders.types';

/** Behaves like the real repository: plain reads, and an unconditional "mark SOLD". */
class FakeOrdersRepository {
  seats = new Map<string, PurchasableSeat>();
  orders: NewPaidOrder[] = [];

  findSeatsForPurchase(seatIds: string[]): Promise<PurchasableSeat[]> {
    const found = seatIds.flatMap((id) => {
      const seat = this.seats.get(id);
      return seat ? [{ ...seat }] : [];
    });
    return Promise.resolve(found);
  }

  createPaidOrder(order: NewPaidOrder): Promise<OrderDetails> {
    this.orders.push(order);
    order.seats.forEach((seat) => {
      this.seats.get(seat.id)!.status = SeatStatus.SOLD;
    });
    return Promise.resolve({
      id: `order-${this.orders.length}`,
      eventId: order.eventId,
      status: OrderStatus.PAID,
      totalAmount: order.seats.reduce((sum, seat) => sum + seat.price, 0n),
      currency: 'VND',
      createdAt: new Date(),
      items: [],
    });
  }
}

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

const alice: AuthUser = { id: 'alice', role: UserRole.BUYER };
const bob: AuthUser = { id: 'bob', role: UserRole.BUYER };

describe('OrdersService (naive buy flow)', () => {
  let repo: FakeOrdersRepository;
  let service: OrdersService;

  beforeEach(() => {
    repo = new FakeOrdersRepository();
    service = new OrdersService(repo as unknown as OrdersRepository);
    ['s1', 's2'].forEach((id) => repo.seats.set(id, seat(id)));
  });

  it('creates a PAID order with the summed total and marks the seats SOLD', async () => {
    const order = await service.placeOrder(alice, ['s1', 's2']);
    expect(order).toMatchObject({
      status: OrderStatus.PAID,
      totalAmount: 1_000_000n,
    });
    expect(repo.seats.get('s1')!.status).toBe(SeatStatus.SOLD);
  });

  it('rejects a seat that is already sold', async () => {
    repo.seats.get('s1')!.status = SeatStatus.SOLD;
    await expect(service.placeOrder(alice, ['s1'])).rejects.toThrow(
      ConflictException,
    );
  });

  it('rejects unknown seats with 404', async () => {
    await expect(service.placeOrder(alice, ['s1', 'nope'])).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects seats from two different events', async () => {
    repo.seats.set('x1', seat('x1', { eventId: 'event-2' }));
    await expect(service.placeOrder(alice, ['s1', 'x1'])).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects seats of an event that is not published', async () => {
    repo.seats.set('d1', seat('d1', { eventStatus: EventStatus.DRAFT }));
    await expect(service.placeOrder(alice, ['d1'])).rejects.toThrow(
      'This event is not on sale',
    );
  });

  // Characterization test: documents the bug Phase 2 fixes. Flip it to expect one
  // success and one 409 once the buy flow locks the seat (Week 5).
  it('KNOWN RACE: two concurrent buyers can both buy the same seat', async () => {
    const results = await Promise.allSettled([
      service.placeOrder(alice, ['s1']),
      service.placeOrder(bob, ['s1']),
    ]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(repo.orders).toHaveLength(2); // one seat, sold twice
  });
});
