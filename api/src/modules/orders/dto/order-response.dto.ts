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
  createdAt!: string;
  items!: OrderLineResponseDto[];

  static from(order: OrderDetails): OrderResponseDto {
    return {
      ...order,
      totalAmount: Number(order.totalAmount),
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((line) => OrderLineResponseDto.from(line)),
    };
  }
}
