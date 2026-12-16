import { ConflictException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { EventStatus } from '../../generated/prisma/enums';
import { EventCatalogService } from '../events/event-catalog.service';
import { EventsService } from '../events/events.service';
import { SeatInputDto } from './dto/create-seats.dto';
import { SeatsRepository, SeatView } from './seats.repository';

// "numeric" sorts row 2 before row 10, which plain string sorting gets wrong.
const collator = new Intl.Collator('en', { numeric: true });

@Injectable()
export class SeatsService {
  constructor(
    private readonly events: EventsService,
    private readonly catalog: EventCatalogService,
    private readonly seats: SeatsRepository,
  ) {}

  /** Seats can only change while the event is a draft: buyers never see a moving seat map. */
  async addSeats(
    actor: AuthUser,
    eventId: string,
    seats: SeatInputDto[],
  ): Promise<number> {
    const event = await this.events.getManageable(actor, eventId);
    if (event.status !== EventStatus.DRAFT) {
      throw new ConflictException('Seats can only be added to draft events');
    }
    return this.seats.createMany(
      eventId,
      seats.map((seat) => ({ ...seat, price: BigInt(seat.price) })),
    );
  }

  /** The seat grid buyers see; 404 unless the event is published. */
  async getSeatMap(eventId: string): Promise<SeatView[]> {
    await this.catalog.getPublished(eventId);
    const seats = await this.seats.findByEvent(eventId);
    return seats.sort(compareSeats);
  }
}

function compareSeats(a: SeatView, b: SeatView): number {
  return (
    collator.compare(a.section, b.section) ||
    collator.compare(a.rowLabel, b.rowLabel) ||
    collator.compare(a.seatNumber, b.seatNumber)
  );
}
