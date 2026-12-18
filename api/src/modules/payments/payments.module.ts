import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { EventsModule } from '../events/events.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ConfirmationConsumer } from './confirmation.consumer';
import { ConfirmationRepository } from './confirmation.repository';
import { MockPaymentProvider } from './mock-payment.provider';
import {
  FileNotificationChannel,
  NOTIFICATION_CHANNEL,
} from './notification-channel';
import { PAYMENT_PROVIDER } from './payment-provider';
import { PaymentQueues } from './payment-queues';
import { PaymentWorkers } from './payment-workers';
import { PaymentsController } from './payments.controller';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { TicketsRepository } from './tickets.repository';
import { TicketsService } from './tickets.service';

@Module({
  imports: [EventsModule, OutboxModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsRepository,
    PaymentsService,
    MockPaymentProvider,
    { provide: PAYMENT_PROVIDER, useExisting: MockPaymentProvider },
    PaymentQueues,
    PaymentWorkers,
    ConfirmationRepository,
    ConfirmationConsumer,
    TicketsRepository,
    TicketsService,
    { provide: NOTIFICATION_CHANNEL, useClass: FileNotificationChannel },
  ],
})
export class PaymentsModule implements OnApplicationBootstrap {
  constructor(
    private readonly config: AppConfigService,
    private readonly queues: PaymentQueues,
    private readonly workers: PaymentWorkers,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.runWorkers) this.startWorkers();
  }

  startWorkers(): void {
    this.queues.start(this.workers.handlers());
  }
}
