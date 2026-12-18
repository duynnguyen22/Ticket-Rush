import { Inject, Module, OnApplicationBootstrap } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { EventsModule } from '../events/events.module';
import { OrdersModule } from '../orders/orders.module';
import { OutboxModule } from '../outbox/outbox.module';
import { ConfirmationConsumer } from './confirmation.consumer';
import { ConfirmationRepository } from './confirmation.repository';
import { MockPaymentProvider } from './mock-payment.provider';
import {
  FileNotificationChannel,
  NOTIFICATION_CHANNEL,
} from './notification-channel';
import { PaymentReconciler } from './payment-reconciler';
import { PAYMENT_PROVIDER, WEBHOOK_SIMULATOR } from './payment-provider';
import {
  PaymentQueues,
  PAYMENT_QUEUES,
  type PaymentQueuePort,
} from './payment-queues';
import { PaymentWorkers } from './payment-workers';
import { PaymentsController } from './payments.controller';
import { PaymentsRepository } from './payments.repository';
import { PaymentsService } from './payments.service';
import { TicketsRepository } from './tickets.repository';
import { TicketsService } from './tickets.service';

@Module({
  imports: [EventsModule, OutboxModule, OrdersModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsRepository,
    PaymentsService,
    MockPaymentProvider,
    { provide: PAYMENT_PROVIDER, useExisting: MockPaymentProvider },
    { provide: WEBHOOK_SIMULATOR, useExisting: MockPaymentProvider },
    { provide: PAYMENT_QUEUES, useClass: PaymentQueues },
    PaymentReconciler,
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
    @Inject(PAYMENT_QUEUES) private readonly queues: PaymentQueuePort,
    private readonly workers: PaymentWorkers,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.runWorkers) this.startWorkers();
  }

  startWorkers(): void {
    this.queues.start(this.workers.handlers());
  }
}
