import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import { AppConfigService } from '../../config/app-config.service';
import { OrderEvents } from '../outbox/order-events';

const queues = ['mock-webhook', 'payment-confirmation', 'email'] as const;
type QueueName = (typeof queues)[number];
type Handlers = Record<QueueName, (id: string) => Promise<void>>;
interface Payload {
  id: string;
}

@Injectable()
export class PaymentQueues implements OnModuleDestroy {
  private readonly logger = new Logger(PaymentQueues.name);
  private readonly producers = new Map<QueueName, Queue<Payload>>();
  private readonly workers: Worker<Payload>[] = [];
  private readonly archiving = new Set<Promise<void>>();
  private readonly deadLetters: Queue<Payload & { reason: string }>;

  constructor(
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
          attempts: 4,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 1000,
        },
      });
      queue.on('error', (err) => this.logger.error(err));
      this.producers.set(name, queue);
    }
    this.deadLetters = new Queue('payments-dlq', options);
    this.deadLetters.on('error', (err) => this.logger.error(err));
  }

  private get prefix(): string {
    return this.config.nodeEnv === 'test' ? `bull-test-${process.pid}` : 'bull';
  }

  async enqueue(name: QueueName, id: string, delay = 0): Promise<void> {
    await this.producers.get(name)!.add(name, { id }, { jobId: id, delay });
  }

  start(handlers: Handlers): void {
    if (this.workers.length) return;
    this.events.start((orderId) => this.enqueue('email', orderId));
    for (const name of queues) {
      const worker = new Worker<Payload>(
        name,
        (job) => handlers[name](job.data.id),
        {
          prefix: this.prefix,
          connection: { url: this.config.redisUrl },
          concurrency: 5,
        },
      );
      worker.on('error', (err) => this.logger.error(err));
      worker.on('failed', (job, error) => {
        if (!job) return;
        const pending = this.archive(job, error).catch((err: unknown) =>
          this.logger.error(err),
        );
        this.archiving.add(pending);
        void pending.finally(() => this.archiving.delete(pending));
      });
      this.workers.push(worker);
    }
  }

  private async archive(job: Job<Payload>, error: Error): Promise<void> {
    if (!(await job.isFailed())) return;
    this.logger.error(
      `${job.name} ${job.id} exhausted retries: ${error.message}`,
    );
    await this.deadLetters.add(
      job.name,
      { ...job.data, reason: error.message },
      {
        jobId: `${job.name}-${job.id}`,
      },
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.events.stop();
    await Promise.all(this.workers.map((worker) => worker.close()));
    await Promise.all(this.archiving);
    const queues = [...this.producers.values(), this.deadLetters];
    await Promise.all(queues.map((queue) => queue.close()));
  }
}
