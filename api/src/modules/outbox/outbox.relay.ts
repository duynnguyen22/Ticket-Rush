import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { retryFailed } from '../../redis/job-recovery';
import { Queue } from 'bullmq';
import { AppConfigService } from '../../config/app-config.service';
import { ORDER_EVENTS } from './order-events';
import { OrderEvent, OutboxRepository } from './outbox.repository';

@Injectable()
export class OutboxRelay implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private nextRecovery = 0;
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly repository: OutboxRepository,
    @Inject(ORDER_EVENTS) private readonly queue: Queue<OrderEvent>,
    private readonly config: AppConfigService,
  ) {}

  onModuleInit(): void {
    if (this.config.nodeEnv === 'test') return;
    this.timer = setInterval(() => {
      this.running ??= this.run()
        .then(() => undefined)
        .catch((error: unknown) => this.logger.error(error))
        .finally(() => {
          this.running = undefined;
        });
    }, 500);
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  private async run() {
    if (Date.now() >= this.nextRecovery) {
      this.nextRecovery = Date.now() + 60_000;
      await this.recover();
    }
    return this.tick();
  }

  recover(now = new Date()) {
    return this.repository.recover(new Date(now.getTime() - 600_000));
  }

  tick(): Promise<number> {
    return this.repository.publishBatch((event) => this.publish(event));
  }

  private async publish(event: OrderEvent): Promise<boolean> {
    try {
      if (await retryFailed(this.queue, event.id)) return true;
      await this.queue.add(event.type, event, { jobId: event.id });
      return true;
    } catch (error) {
      this.logger.error(`Could not publish ${event.id}`, error);
      return false;
    }
  }
}
