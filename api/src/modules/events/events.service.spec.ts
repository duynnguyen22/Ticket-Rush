import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuthUser } from '../../common/auth/auth-user';
import { EventStatus, UserRole } from '../../generated/prisma/enums';
import { EventsRepository } from './events.repository';
import { EventsService } from './events.service';
import { EventChanges, EventDetails, NewEvent } from './events.types';

class FakeEventsRepository {
  rows: EventDetails[] = [];
  seatCounts = new Map<string, number>();

  create(event: NewEvent): Promise<EventDetails> {
    const now = new Date();
    const row: EventDetails = {
      ...event,
      id: `event-${this.rows.length + 1}`,
      description: event.description ?? null,
      status: EventStatus.DRAFT,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(row);
    return Promise.resolve(row);
  }

  findById(id: string): Promise<EventDetails | null> {
    return Promise.resolve(this.rows.find((row) => row.id === id) ?? null);
  }

  update(id: string, changes: EventChanges): Promise<EventDetails> {
    const row = this.rows.find((r) => r.id === id)!;
    Object.assign(row, changes);
    return Promise.resolve(row);
  }

  countSeats(id: string): Promise<number> {
    return Promise.resolve(this.seatCounts.get(id) ?? 0);
  }

  publishIfDraft(id: string): Promise<boolean> {
    const row = this.rows.find(
      (r) => r.id === id && r.status === EventStatus.DRAFT,
    );
    if (row) row.status = EventStatus.PUBLISHED;
    return Promise.resolve(row !== undefined);
  }
}

const owner: AuthUser = { id: 'org-1', role: UserRole.ORGANIZER };
const otherOrganizer: AuthUser = { id: 'org-2', role: UserRole.ORGANIZER };
const admin: AuthUser = { id: 'admin-1', role: UserRole.ADMIN };

const startsAt = new Date(Date.now() + 7 * 24 * 3600 * 1000);
const endsAt = new Date(startsAt.getTime() + 3 * 3600 * 1000);
const DRAFT = { venueId: 'venue-1', title: 'Launch Night', startsAt, endsAt };

describe('EventsService', () => {
  let repo: FakeEventsRepository;
  let service: EventsService;
  let eventId: string;

  beforeEach(async () => {
    repo = new FakeEventsRepository();
    service = new EventsService(repo as unknown as EventsRepository, {
      remember: jest.fn(),
      invalidate: jest.fn(),
    });
    eventId = (await service.create(owner, DRAFT)).id;
  });

  it('creates a DRAFT owned by the caller', () => {
    expect(repo.rows[0]).toMatchObject({
      organizerId: owner.id,
      status: EventStatus.DRAFT,
    });
  });

  it('rejects endsAt before startsAt, also on update', async () => {
    const bad = { ...DRAFT, endsAt: startsAt, startsAt: endsAt };
    await expect(service.create(owner, bad)).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.update(owner, eventId, {
        endsAt: new Date(startsAt.getTime() - 1),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('lets the owner and an admin manage the event, nobody else', async () => {
    await expect(service.getManageable(owner, eventId)).resolves.toBeDefined();
    await expect(service.getManageable(admin, eventId)).resolves.toBeDefined();
    await expect(
      service.getManageable(otherOrganizer, eventId),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns 404 for an unknown event', async () => {
    await expect(service.getManageable(owner, 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('refuses to publish an event without seats', async () => {
    await expect(service.publish(owner, eventId)).rejects.toThrow(
      'Add seats before publishing',
    );
  });

  it('publishes DRAFT -> PUBLISHED once; a second publish is an invalid transition', async () => {
    repo.seatCounts.set(eventId, 10);
    const published = await service.publish(owner, eventId);
    expect(published.status).toBe(EventStatus.PUBLISHED);
    await expect(service.publish(owner, eventId)).rejects.toThrow(
      ConflictException,
    );
  });

  it('refuses to edit a cancelled event', async () => {
    repo.rows[0].status = EventStatus.CANCELLED;
    await expect(
      service.update(owner, eventId, { title: 'New title' }),
    ).rejects.toThrow('Cancelled events cannot be edited');
  });
});
