import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  DEAD_LETTERS,
  type DeadLetters,
  RETRY_ATTEMPTS,
} from '../../redis/job-recovery';
import { Queue, Worker } from 'bullmq';
import { AppConfigService } from '../../config/app-config.service';
import { OrderEvent, OutboxRepository } from './outbox.repository';

export const ORDER_EVENTS = Symbol('ORDER_EVENTS');
const NAME = 'order-events';
const logger = new Logger(NAME);

function options(config: AppConfigService) {
  return {
    connection: { url: config.redisUrl },
    prefix: config.nodeEnv === 'test' ? `bull-test-${process.pid}` : 'bull',
  };
}

export const queueProvider = {
  provide: ORDER_EVENTS,
  inject: [AppConfigService],
  useFactory(config: AppConfigService) {
    const queue = new Queue<OrderEvent>(NAME, {
      ...options(config),
      connection: {
        url: config.redisUrl,
        maxRetriesPerRequest: 1,
        commandTimeout: 2000,
      },
      defaultJobOptions: {
        attempts: RETRY_ATTEMPTS,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 1000,
      },
    });
    queue.on('error', (error) => logger.error(error));
    return queue;
  },
};

@Injectable()
export class OrderEvents {
  private worker?: Worker<OrderEvent>;

  constructor(
    @Inject(DEAD_LETTERS) private readonly deadLetters: DeadLetters,
    private readonly config: AppConfigService,
    private readonly repository: OutboxRepository,
  ) {}

  start(onPaid: (orderId: string) => Promise<void>): void {
    if (this.worker) return;
    this.worker = new Worker<OrderEvent>(
      NAME,
      async ({ data }) => {
        if (await this.repository.received(data.id)) return;
        if (data.type === 'OrderPaid') await onPaid(data.aggregateId);
        await this.repository.recordOnce(data.id);
      },
      options(this.config),
    );
    this.worker.on('error', (error) => logger.error(error));
    this.worker.on('failed', (job, error) =>
      this.deadLetters.archive(job, error),
    );
  }

  async stop(): Promise<void> {
    await this.worker?.close();
  }
}
