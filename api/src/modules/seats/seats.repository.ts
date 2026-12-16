import { Injectable } from '@nestjs/common';
import { SeatStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';

export interface NewSeat {
  section: string;
  rowLabel: string;
  seatNumber: string;
  price: bigint;
}

export interface SeatView extends NewSeat {
  id: string;
  status: SeatStatus;
}

@Injectable()
export class SeatsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One INSERT: all seats are created or none (a duplicate fails the whole batch). */
  async createMany(eventId: string, seats: NewSeat[]): Promise<number> {
    const { count } = await this.prisma.seat.createMany({
      data: seats.map((seat) => ({ ...seat, eventId })),
    });
    return count;
  }

  findByEvent(eventId: string): Promise<SeatView[]> {
    return this.prisma.seat.findMany({
      where: { eventId },
      select: {
        id: true,
        section: true,
        rowLabel: true,
        seatNumber: true,
        price: true,
        status: true,
      },
    });
  }
}
