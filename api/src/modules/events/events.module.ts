import { Module } from '@nestjs/common';
import { EventCatalogController } from './event-catalog.controller';
import { EventCatalogRepository } from './event-catalog.repository';
import { EventCatalogService } from './event-catalog.service';
import { EventsController } from './events.controller';
import { EventsRepository } from './events.repository';
import { EventsService } from './events.service';

@Module({
  controllers: [EventCatalogController, EventsController],
  providers: [
    EventsService,
    EventsRepository,
    EventCatalogService,
    EventCatalogRepository,
  ],
  exports: [EventsService, EventCatalogService],
})
export class EventsModule {}
