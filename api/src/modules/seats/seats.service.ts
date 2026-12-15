import { ConflictException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { EventStatus } from '../../generated/prisma/enums';
import { EventsService } from '../events/events.service';
import { SeatInputDto } from './dto/create-seats.dto';
import { SeatsRepository } from './seats.repository';

@Injectable()
export class SeatsService {
  constructor(
    private readonly events: EventsService,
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
}
