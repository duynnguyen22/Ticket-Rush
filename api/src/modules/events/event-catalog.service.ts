import { Injectable, NotFoundException } from '@nestjs/common';
import { EventCatalogRepository } from './event-catalog.repository';
import { EventSummary } from './events.types';

const LIST_LIMIT = 100;

@Injectable()
export class EventCatalogService {
  constructor(private readonly catalog: EventCatalogRepository) {}

  listUpcoming(): Promise<EventSummary[]> {
    return this.catalog.findUpcoming(new Date(), LIST_LIMIT);
  }

  /** Drafts and cancelled events are invisible to buyers: 404, not 403. */
  async getPublished(eventId: string): Promise<EventSummary> {
    const event = await this.catalog.findPublishedById(eventId);
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }
}
