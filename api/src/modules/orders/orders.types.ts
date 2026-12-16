import {
  EventStatus,
  OrderStatus,
  SeatStatus,
} from '../../generated/prisma/enums';

/** A seat as the buy flow needs to check it. */
export interface PurchasableSeat {
  id: string;
  eventId: string;
  eventStatus: EventStatus;
  section: string;
  rowLabel: string;
  seatNumber: string;
  price: bigint;
  status: SeatStatus;
}

export interface NewPaidOrder {
  userId: string;
  eventId: string;
  seats: PurchasableSeat[];
}

export interface OrderLine {
  seatId: string;
  section: string;
  rowLabel: string;
  seatNumber: string;
  unitPrice: bigint;
}

export interface OrderDetails {
  id: string;
  eventId: string;
  status: OrderStatus;
  totalAmount: bigint;
  currency: string;
  createdAt: Date;
  items: OrderLine[];
}
