import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { AppConfigService } from '../../config/app-config.service';
import { OrderEvent, OutboxRepository } from './outbox.repository';

export const ORDER_EVENTS = Symbol('ORDER_EVENTS');
export const ORDER_EVENT_WORKER = Symbol('ORDER_EVENT_WORKER');
const NAME = 'order-events';
const logger = new Logger(NAME);

function options(config: AppConfigService) {
  return {
    connection: { url: config.redisUrl },
    prefix: config.nodeEnv === 'test' ? 'bull-test' : 'bull',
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
        attempts: 8,
        backoff: { type: 'exponential', delay: 500 },
        removeOnComplete: 1000,
      },
    });
    queue.on('error', (error) => logger.error(error));
    return queue;
  },
};

export const workerProvider = {
  provide: ORDER_EVENT_WORKER,
  inject: [AppConfigService, OutboxRepository],
  useFactory(config: AppConfigService, repository: OutboxRepository) {
    const worker = new Worker<OrderEvent>(
      NAME,
      (job) => repository.recordOnce(job.data.id),
      options(config),
    );
    worker.on('error', (error) => logger.error(error));
    worker.on('failed', (job, error) =>
      logger.error(`Event ${job?.id} failed`, error),
    );
    return worker;
  },
};
