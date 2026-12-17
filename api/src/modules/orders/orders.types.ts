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

/** A PENDING order whose seats are HELD until `expiresAt`. */
export interface NewPendingOrder {
  userId: string;
  eventId: string;
  seats: PurchasableSeat[];
  expiresAt: Date;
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
  userId: string;
  eventId: string;
  status: OrderStatus;
  totalAmount: bigint;
  currency: string;
  expiresAt: Date | null;
  createdAt: Date;
  items: OrderLine[];
}
