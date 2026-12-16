import { SeatStatus } from '../../../generated/prisma/enums';
import { SeatView } from '../seats.repository';

export class SeatResponseDto {
  id!: string;
  section!: string;
  rowLabel!: string;
  seatNumber!: string;
  /** Smallest currency unit (VND). */
  price!: number;
  status!: SeatStatus;

  static from(seat: SeatView): SeatResponseDto {
    return { ...seat, price: Number(seat.price) };
  }
}
