import { EventStatus } from '../../../generated/prisma/enums';
import { EventDetails } from '../events.types';

export class EventResponseDto {
  id!: string;
  venueId!: string;
  organizerId!: string;
  title!: string;
  description!: string | null;
  startsAt!: string;
  endsAt!: string;
  status!: EventStatus;

  static from(event: EventDetails): EventResponseDto {
    return {
      id: event.id,
      venueId: event.venueId,
      organizerId: event.organizerId,
      title: event.title,
      description: event.description,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
      status: event.status,
    };
  }
}
