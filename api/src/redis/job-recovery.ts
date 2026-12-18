import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { AppConfigService } from '../config/app-config.service';

export const DEAD_LETTERS = Symbol('DEAD_LETTERS');
export const RETRY_ATTEMPTS = 10;

export async function retryFailed<T>(
  queue: Queue<T>,
  id: string,
): Promise<boolean> {
  const job = await queue.getJob(id);
  if (!job || !(await job.isFailed())) return false;
  try {
    await job.retry('failed', {
      resetAttemptsMade: true,
      resetAttemptsStarted: true,
    });
  } catch (error) {
    // A competing producer can move this failed job first.
    if (await job.isFailed()) throw error;
    return false;
  }
  return true;
}

@Injectable()
export class DeadLetters implements OnApplicationShutdown {
  private readonly logger = new Logger(DeadLetters.name);
  private readonly pending = new Set<Promise<void>>();
  private readonly queues = new Map<string, Queue>();

  constructor(private readonly config: AppConfigService) {}

  archive(job: Job<{ id: string }> | undefined, error: Error): void {
    if (!job) return;
    const work = this.copy(job, error).catch((err: unknown) =>
      this.logger.error(err),
    );
    this.pending.add(work);
    void work.finally(() => this.pending.delete(work));
  }

  private async copy(job: Job<{ id: string }>, error: Error) {
    if (!(await job.isFailed())) return;
    this.logger.error(
      `${job.name} ${job.id} exhausted retries: ${error.message}`,
    );
    const queue = this.queue(
      job.queueName === 'order-events' ? 'order-events-dlq' : 'payments-dlq',
    );
    await queue.add(
      job.name,
      { ...job.data, reason: error.message },
      { jobId: `${job.name}-${job.id}` },
    );
  }

  private queue(name: string) {
    const existing = this.queues.get(name);
    if (existing) return existing;
    const queue = new Queue(name, {
      prefix:
        this.config.nodeEnv === 'test' ? `bull-test-${process.pid}` : 'bull',
      connection: { url: this.config.redisUrl, maxRetriesPerRequest: 1 },
    });
    queue.on('error', (error) => this.logger.error(error));
    this.queues.set(name, queue);
    return queue;
  }

  async onApplicationShutdown() {
    await Promise.all(this.pending);
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
  }
}
