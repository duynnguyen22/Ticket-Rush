import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface NewSeat {
  section: string;
  rowLabel: string;
  seatNumber: string;
  price: bigint;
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
}
