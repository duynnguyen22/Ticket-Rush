export type UserRole = "ADMIN" | "ORGANIZER" | "BUYER";

export type SeatStatus = "AVAILABLE" | "HELD" | "SOLD";

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}

export interface EventSummary {
  id: string;
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  venueName: string;
  venueCity: string;
  availableSeats: number;
  waitingRoomEnabled?: boolean;
}

export interface Seat {
  id: string;
  section: string;
  rowLabel: string;
  seatNumber: string;
  price: number;
  status: SeatStatus;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  createdAt: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  user: AuthUser;
}

export interface OrderItem {
  seatId: string;
  section: string;
  rowLabel: string;
  seatNumber: string;
  unitPrice: number;
}

export type OrderStatus = "PENDING" | "PAID" | "EXPIRED" | "CANCELLED";

export interface OrderResponse {
  id: string;
  eventId: string;
  status: OrderStatus;
  totalAmount: number;
  currency: "VND";
  expiresAt: string | null;
  createdAt: string;
  items: OrderItem[];
}

export type PaymentStatus = "PENDING" | "SUCCEEDED" | "FAILED";

export interface PaymentResponse {
  paymentId: string;
  orderId: string;
  status: PaymentStatus;
}

export interface TicketSeat {
  section: string;
  rowLabel?: string;
  seatNumber?: string;
  row?: string;
  number?: string | number;
}

export interface TicketResponse {
  orderId: string;
  eventTitle: string;
  seats: TicketSeat[];
  qrDataUrl: string;
}

export interface QueueStatusResponse {
  position: number;
  admitted: boolean;
  admissionToken: string | null;
  expiresAt: string | null;
}
