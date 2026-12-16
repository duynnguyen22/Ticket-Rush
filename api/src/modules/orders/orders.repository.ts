import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { OrderStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { SEAT_CLAIM } from './claims/seat-claim';
import type { SeatClaim } from './claims/seat-claim';
import { NewPaidOrder, OrderDetails } from './orders.types';

const ORDER_SELECT = {
  id: true,
  eventId: true,
  status: true,
  totalAmount: true,
  currency: true,
  createdAt: true,
  items: {
    select: {
      seatId: true,
      unitPrice: true,
      seat: { select: { section: true, rowLabel: true, seatNumber: true } },
    },
  },
} as const;

@Injectable()
export class OrdersRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SEAT_CLAIM) private readonly seatClaim: SeatClaim,
  ) {}

  /**
   * One transaction: claim the seats (the strategy decides how), then insert the
   * order. If the claim throws, nothing is written.
   */
  purchase(userId: string, seatIds: string[]): Promise<OrderDetails> {
    return this.prisma.$transaction(async (tx) => {
      const seats = await this.seatClaim.claim(tx, seatIds);
      return insertPaidOrder(tx, { userId, eventId: seats[0].eventId, seats });
    });
  }
}

async function insertPaidOrder(
  tx: Prisma.TransactionClient,
  order: NewPaidOrder,
): Promise<OrderDetails> {
  const created = await tx.order.create({
    data: {
      userId: order.userId,
      eventId: order.eventId,
      status: OrderStatus.PAID,
      totalAmount: sumPrices(order.seats),
      items: {
        create: order.seats.map((s) => ({ seatId: s.id, unitPrice: s.price })),
      },
    },
    select: ORDER_SELECT,
  });
  const { items, ...rest } = created;
  return {
    ...rest,
    items: items.map(({ seat, ...item }) => ({ ...item, ...seat })),
  };
}

function sumPrices(seats: { price: bigint }[]): bigint {
  return seats.reduce((total, seat) => total + seat.price, 0n);
}
