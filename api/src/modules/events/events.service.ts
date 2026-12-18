import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { EventStatus, UserRole } from '../../generated/prisma/enums';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { EVENT_CACHE, type EventCache } from './event-cache';
import { EventsRepository } from './events.repository';
import { EventDetails } from './events.types';

@Injectable()
export class EventsService {
  constructor(
    private readonly events: EventsRepository,
    @Inject(EVENT_CACHE) private readonly cache: EventCache,
  ) {}

  async create(actor: AuthUser, dto: CreateEventDto): Promise<EventDetails> {
    assertValidSchedule(dto.startsAt, dto.endsAt);
    return await this.events.create({ ...dto, organizerId: actor.id });
  }

  async update(
    actor: AuthUser,
    eventId: string,
    dto: UpdateEventDto,
  ): Promise<EventDetails> {
    const event = await this.getManageable(actor, eventId);
    if (event.status === EventStatus.CANCELLED) {
      throw new ConflictException('Cancelled events cannot be edited');
    }
    assertValidSchedule(
      dto.startsAt ?? event.startsAt,
      dto.endsAt ?? event.endsAt,
    );
    const updated = await this.events.update(eventId, dto);
    await this.cache.invalidate(eventId);
    return updated;
  }

  /** DRAFT -> PUBLISHED, only with at least one seat. Any other transition is rejected. */
  async publish(actor: AuthUser, eventId: string): Promise<EventDetails> {
    const event = await this.getManageable(actor, eventId);
    if (event.status !== EventStatus.DRAFT) {
      throw new ConflictException('Only draft events can be published');
    }
    if ((await this.events.countSeats(eventId)) === 0) {
      throw new ConflictException('Add seats before publishing');
    }
    if (!(await this.events.publishIfDraft(eventId))) {
      throw new ConflictException('Event was changed by another request');
    }
    return { ...event, status: EventStatus.PUBLISHED };
  }

  /** The event, if the caller is its organizer or an admin. Used by SeatsService too. */
  async getManageable(actor: AuthUser, eventId: string): Promise<EventDetails> {
    const event = await this.events.findById(eventId);
    if (!event) throw new NotFoundException('Event not found');
    const isOwner = event.organizerId === actor.id;
    if (!isOwner && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException('You can only manage your own events');
    }
    return event;
  }
}

function assertValidSchedule(startsAt: Date, endsAt: Date): void {
  if (endsAt <= startsAt) {
    throw new BadRequestException('endsAt must be after startsAt');
  }
}
