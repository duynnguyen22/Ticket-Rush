import { Inject, Injectable } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { Prisma } from '../../generated/prisma/client';
import { OrderStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { SEAT_CLAIM } from './claims/seat-claim';
import type { SeatClaim } from './claims/seat-claim';
import { NewPendingOrder, OrderDetails } from './orders.types';

export const ORDER_SELECT = {
  id: true,
  userId: true,
  eventId: true,
  status: true,
  totalAmount: true,
  currency: true,
  expiresAt: true,
  createdAt: true,
  items: {
    where: { releasedAt: null },
    select: {
      seatId: true,
      unitPrice: true,
      seat: { select: { section: true, rowLabel: true, seatNumber: true } },
    },
  },
} as const;

type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

export interface HoldRequest {
  userId: string;
  seatIds: string[];
}

@Injectable()
export class OrdersRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    @Inject(SEAT_CLAIM) private readonly seatClaim: SeatClaim,
  ) {}

  /**
   * One transaction: claim the seats (the strategy decides how), then insert a
   * PENDING order that holds them. If the claim throws, nothing is written.
   */
  hold({ userId, seatIds }: HoldRequest): Promise<OrderDetails> {
    // Admitted buyers have already waited in line. Allow a bounded pool wait (ADR-006).
    const options = this.config.waitingRoomEnabled
      ? { maxWait: 5000 }
      : undefined;
    return this.prisma.$transaction(async (tx) => {
      const holdUntil = new Date(
        Date.now() + this.config.holdTtlSeconds * 1000,
      );
      const seats = await this.seatClaim.claim(tx, seatIds, holdUntil);
      return insertPendingOrder(tx, {
        userId,
        eventId: seats[0].eventId,
        seats,
        expiresAt: holdUntil,
      });
    }, options);
  }

  async findOwned(id: string, userId: string): Promise<OrderDetails | null> {
    const row = await this.prisma.order.findFirst({
      where: { id, userId },
      select: ORDER_SELECT,
    });
    return row && toOrderDetails(row);
  }
}

async function insertPendingOrder(
  tx: Prisma.TransactionClient,
  order: NewPendingOrder,
): Promise<OrderDetails> {
  const created = await tx.order.create({
    data: {
      userId: order.userId,
      eventId: order.eventId,
      status: OrderStatus.PENDING,
      expiresAt: order.expiresAt,
      totalAmount: sumPrices(order.seats),
      items: {
        create: order.seats.map((s) => ({ seatId: s.id, unitPrice: s.price })),
      },
    },
    select: ORDER_SELECT,
  });
  return toOrderDetails(created);
}

export function toOrderDetails({ items, ...rest }: OrderRow): OrderDetails {
  return {
    ...rest,
    items: items.map(({ seat, ...item }) => ({ ...item, ...seat })),
  };
}

function sumPrices(seats: { price: bigint }[]): bigint {
  return seats.reduce((total, seat) => total + seat.price, 0n);
}
