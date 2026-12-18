import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class TicketsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findOwned(orderId: string, userId: string) {
    if (!userId) return Promise.resolve(null);
    return this.find({ id: orderId, userId });
  }

  findForDelivery(orderId: string) {
    return this.find({ id: orderId });
  }

  private async find(where: { id: string; userId?: string }) {
    const row = await this.prisma.order.findFirst({
      where,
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
