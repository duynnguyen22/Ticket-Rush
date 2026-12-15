import { EventStatus } from '../../generated/prisma/enums';

export interface EventDetails {
  id: string;
  venueId: string;
  organizerId: string;
  title: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date;
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewEvent {
  venueId: string;
  organizerId: string;
  title: string;
  description?: string;
  startsAt: Date;
  endsAt: Date;
}

export interface EventChanges {
  title?: string;
  description?: string;
  startsAt?: Date;
  endsAt?: Date;
}
