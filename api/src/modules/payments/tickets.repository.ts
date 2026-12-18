import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class TicketsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(orderId: string, userId?: string) {
    const row = await this.prisma.order.findFirst({
      where: { id: orderId, userId },
      select: {
        id: true,
        status: true,
        event: { select: { title: true } },
        user: { select: { email: true } },
        items: {
          where: { releasedAt: null },
          orderBy: { seatId: 'asc' },
          select: {
            seat: {
              select: { section: true, rowLabel: true, seatNumber: true },
            },
          },
        },
      },
    });
    return (
      row && {
        orderId: row.id,
        status: row.status,
        email: row.user.email,
        eventTitle: row.event.title,
        seats: row.items.map(({ seat }) => seat),
      }
    );
  }
}
