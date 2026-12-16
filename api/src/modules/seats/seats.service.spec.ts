import { NotFoundException } from '@nestjs/common';
import { SeatStatus } from '../../generated/prisma/enums';
import { EventCatalogService } from '../events/event-catalog.service';
import { EventsService } from '../events/events.service';
import { SeatsRepository, SeatView } from './seats.repository';
import { SeatsService } from './seats.service';

function seat(section: string, rowLabel: string, seatNumber: string): SeatView {
  return {
    id: `${section}-${rowLabel}-${seatNumber}`,
    section,
    rowLabel,
    seatNumber,
    price: 100n,
    status: SeatStatus.AVAILABLE,
  };
}

function buildService(published: boolean, seats: SeatView[]): SeatsService {
  const catalog = {
    getPublished: () =>
      published
        ? Promise.resolve({})
        : Promise.reject(new NotFoundException('Event not found')),
  };
  const repo = { findByEvent: () => Promise.resolve(seats) };
  return new SeatsService(
    {} as EventsService,
    catalog as unknown as EventCatalogService,
    repo as unknown as SeatsRepository,
  );
}

describe('SeatsService.getSeatMap', () => {
  it('sorts by section, then row and seat numerically (2 before 10)', async () => {
    const service = buildService(true, [
      seat('B', '1', '1'),
      seat('A', '10', '1'),
      seat('A', '2', '10'),
      seat('A', '2', '9'),
    ]);
    const ids = (await service.getSeatMap('event-1')).map((s) => s.id);
    expect(ids).toEqual(['A-2-9', 'A-2-10', 'A-10-1', 'B-1-1']);
  });

  it('returns 404 when the event is not published', async () => {
    const service = buildService(false, []);
    await expect(service.getSeatMap('draft')).rejects.toThrow(
      NotFoundException,
    );
  });
});
