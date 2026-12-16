import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { SeatMapController } from './seat-map.controller';
import { SeatsController } from './seats.controller';
import { SeatsRepository } from './seats.repository';
import { SeatsService } from './seats.service';

@Module({
  imports: [EventsModule],
  controllers: [SeatMapController, SeatsController],
  providers: [SeatsService, SeatsRepository],
})
export class SeatsModule {}
