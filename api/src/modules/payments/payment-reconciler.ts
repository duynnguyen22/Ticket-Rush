import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service';
import { PAYMENT_QUEUES, type PaymentQueuePort } from './payment-queues';
import { PaymentsRepository } from './payments.repository';

@Injectable()
export class PaymentReconciler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentReconciler.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  constructor(
    private readonly payments: PaymentsRepository,
    @Inject(PAYMENT_QUEUES) private readonly queues: PaymentQueuePort,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit() {
    if (this.config.nodeEnv === 'test') return;
    this.timer = setInterval(() => {
      this.running ??= this.tick()
        .then(() => undefined)
        .catch((error: unknown) => this.logger.error(error))
        .finally(() => {
          this.running = undefined;
        });
    }, 30_000);
  }

  async tick(now = new Date()) {
    const rows = await this.payments.claimStale(now);
    const results = await Promise.allSettled(
      rows.map(({ id }) => this.queues.enqueue('payment-confirmation', id)),
    );
    for (const result of results) {
      if (result.status === 'rejected') this.logger.error(result.reason);
    }
    return rows.length;
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }
}
