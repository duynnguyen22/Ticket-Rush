import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AdmissionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async belongsToEvent(eventId: string, seatIds: string[]): Promise<boolean> {
    const count = await this.prisma.seat.count({
      where: { eventId, id: { in: seatIds } },
    });
    return count === seatIds.length;
  }
}
