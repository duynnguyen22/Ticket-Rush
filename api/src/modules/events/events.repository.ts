import { Injectable } from '@nestjs/common';
import { EventStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { EventChanges, EventDetails, NewEvent } from './events.types';

@Injectable()
export class EventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(event: NewEvent): Promise<EventDetails> {
    return this.prisma.event.create({ data: event });
  }

  findById(id: string): Promise<EventDetails | null> {
    return this.prisma.event.findUnique({ where: { id } });
  }

  update(id: string, changes: EventChanges): Promise<EventDetails> {
    return this.prisma.event.update({ where: { id }, data: changes });
  }

  async countSeats(id: string): Promise<number> {
    const event = await this.prisma.event.findUnique({
      where: { id },
      select: { _count: { select: { seats: true } } },
    });
    return event?._count.seats ?? 0;
  }

  /** Conditional update: false if the event was no longer DRAFT (lost a race). */
  async publishIfDraft(id: string): Promise<boolean> {
    const { count } = await this.prisma.event.updateMany({
      where: { id, status: EventStatus.DRAFT },
      data: { status: EventStatus.PUBLISHED },
    });
    return count === 1;
  }
}
