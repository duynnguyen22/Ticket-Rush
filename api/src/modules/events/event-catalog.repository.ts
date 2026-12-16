import { Injectable } from '@nestjs/common';
import { EventStatus, SeatStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { EventSummary } from './events.types';

const SUMMARY_SELECT = {
  id: true,
  title: true,
  description: true,
  startsAt: true,
  endsAt: true,
  venue: { select: { name: true, city: true } },
  _count: { select: { seats: { where: { status: SeatStatus.AVAILABLE } } } },
} as const;

interface SummaryRow {
  id: string;
  title: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date;
  venue: { name: string; city: string };
  _count: { seats: number };
}

/** Read side for buyers: only PUBLISHED events are ever returned. */
@Injectable()
export class EventCatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Served by idx_events_status_starts_at (status, starts_at). */
  async findUpcoming(now: Date, take: number): Promise<EventSummary[]> {
    const rows = await this.prisma.event.findMany({
      where: { status: EventStatus.PUBLISHED, startsAt: { gt: now } },
      orderBy: { startsAt: 'asc' },
      take,
      select: SUMMARY_SELECT,
    });
    return rows.map(toSummary);
  }

  async findPublishedById(id: string): Promise<EventSummary | null> {
    const row = await this.prisma.event.findFirst({
      where: { id, status: EventStatus.PUBLISHED },
      select: SUMMARY_SELECT,
    });
    return row ? toSummary(row) : null;
  }
}

function toSummary(row: SummaryRow): EventSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    venueName: row.venue.name,
    venueCity: row.venue.city,
    availableSeats: row._count.seats,
  };
}
