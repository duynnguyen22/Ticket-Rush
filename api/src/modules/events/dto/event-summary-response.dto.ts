import { EventSummary } from '../events.types';

export class EventSummaryResponseDto {
  id!: string;
  title!: string;
  description!: string | null;
  startsAt!: string;
  endsAt!: string;
  venueName!: string;
  venueCity!: string;
  availableSeats!: number;

  static from(event: EventSummary): EventSummaryResponseDto {
    return {
      ...event,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
    };
  }
}
