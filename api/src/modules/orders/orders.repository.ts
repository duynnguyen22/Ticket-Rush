import { Injectable } from '@nestjs/common';
import { OrderStatus, SeatStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { NewPaidOrder, OrderDetails, PurchasableSeat } from './orders.types';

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
  constructor(private readonly prisma: PrismaService) {}

  /** A plain SELECT: no row lock, so the status it returns can be stale a moment later. */
  async findSeatsForPurchase(seatIds: string[]): Promise<PurchasableSeat[]> {
    const rows = await this.prisma.seat.findMany({
      where: { id: { in: seatIds } },
      include: { event: { select: { status: true } } },
    });
    return rows.map(({ event, ...seat }) => ({
      ...seat,
      eventStatus: event.status,
    }));
  }

  /** Both writes commit together or not at all (one transaction). */
  async createPaidOrder(order: NewPaidOrder): Promise<OrderDetails> {
    const seatIds = order.seats.map((seat) => seat.id);
    const [created] = await this.prisma.$transaction([
      this.prisma.order.create({
        data: {
          userId: order.userId,
          eventId: order.eventId,
          status: OrderStatus.PAID,
          totalAmount: sumPrices(order.seats),
          items: {
            create: order.seats.map((s) => ({
              seatId: s.id,
              unitPrice: s.price,
            })),
          },
        },
        select: ORDER_SELECT,
      }),
      // RACE (kept on purpose until Phase 2): no "AND status = 'AVAILABLE'" here,
      // so a seat another buyer bought after our SELECT gets sold a second time.
      this.prisma.seat.updateMany({
        where: { id: { in: seatIds } },
        data: { status: SeatStatus.SOLD },
      }),
    ]);
    const { items, ...rest } = created;
    return {
      ...rest,
      items: items.map(({ seat, ...item }) => ({ ...item, ...seat })),
    };
  }
}

function sumPrices(seats: { price: bigint }[]): bigint {
  return seats.reduce((total, seat) => total + seat.price, 0n);
}
