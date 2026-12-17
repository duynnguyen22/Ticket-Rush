import { OrderStatus } from '../../../generated/prisma/enums';
import { OrderDetails, OrderLine } from '../orders.types';

export class OrderLineResponseDto {
  seatId!: string;
  section!: string;
  rowLabel!: string;
  seatNumber!: string;
  unitPrice!: number;

  static from(line: OrderLine): OrderLineResponseDto {
    return { ...line, unitPrice: Number(line.unitPrice) };
  }
}

export class OrderResponseDto {
  id!: string;
  eventId!: string;
  status!: OrderStatus;
  /** Smallest currency unit (VND). */
  totalAmount!: number;
  currency!: string;
  /** While PENDING: pay before this time or the hold is released. */
  expiresAt!: string | null;
  createdAt!: string;
  items!: OrderLineResponseDto[];

  static from(order: OrderDetails): OrderResponseDto {
    return {
      id: order.id,
      eventId: order.eventId,
      status: order.status,
      totalAmount: Number(order.totalAmount),
      currency: order.currency,
      expiresAt: order.expiresAt?.toISOString() ?? null,
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((line) => OrderLineResponseDto.from(line)),
    };
  }
}
