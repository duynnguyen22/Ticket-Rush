import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { AppConfigService } from '../../config/app-config.service';
import { ConfirmationRepository } from './confirmation.repository';
import { EVENT_CACHE, type EventCache } from '../events/event-cache';

@Injectable()
export class ConfirmationConsumer {
  private readonly logger = new Logger(ConfirmationConsumer.name);

  constructor(
    private readonly confirmations: ConfirmationRepository,
    @Inject(EVENT_CACHE) private readonly cache: EventCache,
    private readonly config: AppConfigService,
  ) {}

  async process(paymentId: string): Promise<void> {
    this.logger.log(`Confirming payment ${paymentId}`);
    if (this.config.paymentJobDelayMs)
      await delay(this.config.paymentJobDelayMs);
    const { orderId, eventId, needsReview, replay } =
      await this.confirmations.confirm(paymentId);
    if (needsReview) {
      this.logger.warn(
        `Payment ${paymentId} needs refund review for order ${orderId}`,
      );
      return;
    }
    if (!replay) this.logger.log(`Order ${orderId} transitioned to PAID`);
    if (eventId) await this.cache.invalidate(eventId);
  }
}
