import { Module } from '@nestjs/common';
import { EventsModule } from '../events/events.module';
import { AdmissionTokens } from './admission-tokens';
import { AdmissionRepository } from './admission.repository';
import { AdmissionService } from './admission.service';
import { Admitter } from './admitter';
import { QueueStore } from './queue.store';
import { WaitingRoomController } from './waiting-room.controller';
import { WaitingRoomService } from './waiting-room.service';

@Module({
  imports: [EventsModule],
  controllers: [WaitingRoomController],
  providers: [
    WaitingRoomService,
    QueueStore,
    Admitter,
    AdmissionTokens,
    AdmissionRepository,
    AdmissionService,
  ],
  exports: [AdmissionService],
})
export class WaitingRoomModule {}
