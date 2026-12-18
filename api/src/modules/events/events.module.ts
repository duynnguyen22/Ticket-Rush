import { Module } from '@nestjs/common';
import { EVENT_CACHE } from './event-cache';
import { EventCatalogController } from './event-catalog.controller';
import { EventCatalogRepository } from './event-catalog.repository';
import { EventCatalogService } from './event-catalog.service';
import { EventsController } from './events.controller';
import { EventsRepository } from './events.repository';
import { EventsService } from './events.service';
import { RedisEventCache } from './redis-event-cache';

@Module({
  controllers: [EventCatalogController, EventsController],
  providers: [
    { provide: EVENT_CACHE, useClass: RedisEventCache },
    EventsService,
    EventsRepository,
    EventCatalogService,
    EventCatalogRepository,
  ],
  exports: [EventsService, EventCatalogService, EVENT_CACHE],
})
export class EventsModule {}
