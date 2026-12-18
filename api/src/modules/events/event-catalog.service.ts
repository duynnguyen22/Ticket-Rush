import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { EVENT_CACHE, type EventCache } from './event-cache';
import { EventCatalogRepository } from './event-catalog.repository';
import { EventSummary } from './events.types';

const LIST_LIMIT = 100;

@Injectable()
export class EventCatalogService {
  constructor(
    private readonly catalog: EventCatalogRepository,
    @Inject(EVENT_CACHE) private readonly cache: EventCache,
  ) {}

  listUpcoming(): Promise<EventSummary[]> {
    return this.catalog.findUpcoming(new Date(), LIST_LIMIT);
  }

  /** Drafts and cancelled events are invisible to buyers: 404, not 403. */
  getPublished(eventId: string): Promise<EventSummary> {
    return this.cache.remember(eventId, () => this.loadPublished(eventId));
  }

  private async loadPublished(eventId: string): Promise<EventSummary> {
    const event = await this.catalog.findPublishedById(eventId);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
