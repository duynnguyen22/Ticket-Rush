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
  waitingRoomEnabled!: boolean;

  static from(
    event: EventSummary,
    waitingRoomEnabled: boolean,
  ): EventSummaryResponseDto {
    return {
      ...event,
      waitingRoomEnabled,
      startsAt: event.startsAt.toISOString(),
      endsAt: event.endsAt.toISOString(),
    };
  }
}
