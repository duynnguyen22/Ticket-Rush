import { Injectable, Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { AppConfigService } from '../../config/app-config.service';
import { ConfirmationRepository } from './confirmation.repository';
import { PaymentQueues } from './payment-queues';

@Injectable()
export class ConfirmationConsumer {
  private readonly logger = new Logger(ConfirmationConsumer.name);

  constructor(
    private readonly confirmations: ConfirmationRepository,
    private readonly queues: PaymentQueues,
    private readonly config: AppConfigService,
  ) {}

  async process(paymentId: string): Promise<void> {
    this.logger.log(`Confirming payment ${paymentId}`);
    if (this.config.paymentJobDelayMs)
      await delay(this.config.paymentJobDelayMs);
    const { orderId, needsReview, replay } =
      await this.confirmations.confirm(paymentId);
    if (needsReview) {
      this.logger.warn(
        `Payment ${paymentId} needs refund review for order ${orderId}`,
      );
      return;
    }
    if (!replay) this.logger.log(`Order ${orderId} transitioned to PAID`);
    // A worker can die after COMMIT but before enqueueing the ticket.
    await this.queues.enqueue('email', orderId);
  }
}
