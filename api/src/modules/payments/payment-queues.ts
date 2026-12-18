import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import {
  DEAD_LETTERS,
  type DeadLetters,
  RETRY_ATTEMPTS,
  retryFailed,
} from '../../redis/job-recovery';
import { AppConfigService } from '../../config/app-config.service';
import { OrderEvents } from '../outbox/order-events';

const queues = ['mock-webhook', 'payment-confirmation', 'email'] as const;
type QueueName = (typeof queues)[number];
export const PAYMENT_QUEUES = Symbol('PAYMENT_QUEUES');
interface Handlers {
  'mock-webhook': (id: string, capturedAt: string) => Promise<void>;
  'payment-confirmation': (id: string) => Promise<void>;
  email: (id: string) => Promise<void>;
}
export interface PaymentQueuePort {
  enqueue(name: QueueName, id: string, delay?: number): Promise<void>;
  start(handlers: Handlers): void;
}
interface Payload {
  id: string;
  capturedAt?: string;
}

@Injectable()
export class PaymentQueues implements PaymentQueuePort, OnModuleDestroy {
  private readonly logger = new Logger(PaymentQueues.name);
  private readonly producers = new Map<QueueName, Queue<Payload>>();
  private readonly workers: Worker<Payload>[] = [];
  constructor(
    @Inject(DEAD_LETTERS) private readonly deadLetters: DeadLetters,
    private readonly config: AppConfigService,
    private readonly events: OrderEvents,
  ) {
    const options = {
      connection: { url: config.redisUrl, maxRetriesPerRequest: 1 },
      prefix: this.prefix,
    };
    for (const name of queues) {
      const queue = new Queue<Payload>(name, {
        ...options,
        defaultJobOptions: {
          attempts: name === 'email' ? 4 : RETRY_ATTEMPTS,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 1000,
        },
      });
      queue.on('error', (err) => this.logger.error(err));
      this.producers.set(name, queue);
    }
  }

  private get prefix(): string {
    return this.config.nodeEnv === 'test' ? `bull-test-${process.pid}` : 'bull';
  }

  async enqueue(name: QueueName, id: string, delay = 0): Promise<void> {
    const queue = this.producers.get(name)!;
    if (await retryFailed(queue, id)) return;
    await queue.add(name, { id }, { jobId: id, delay });
  }

  start(handlers: Handlers): void {
    if (this.workers.length) return;
    this.events.start((orderId) => this.enqueue('email', orderId));
    for (const name of queues) {
      const worker = new Worker<Payload>(
        name,
        (job) => this.process(job, name, handlers),
        {
          prefix: this.prefix,
          connection: { url: this.config.redisUrl },
          concurrency: 5,
        },
      );
      worker.on('error', (err) => this.logger.error(err));
      worker.on('failed', (job, error) => this.deadLetters.archive(job, error));
      this.workers.push(worker);
    }
  }

  private async process(
    job: Job<Payload>,
    name: QueueName,
    handlers: Handlers,
  ) {
    if (name !== 'mock-webhook') return handlers[name](job.data.id);
    const capturedAt = job.data.capturedAt ?? new Date().toISOString();
    if (!job.data.capturedAt) await job.updateData({ ...job.data, capturedAt });
    await handlers[name](job.data.id, capturedAt);
  }

  async onModuleDestroy(): Promise<void> {
    await this.events.stop();
    await Promise.all(this.workers.map((worker) => worker.close()));
    const queues = [...this.producers.values()];
    await Promise.all(queues.map((queue) => queue.close()));
  }
}
