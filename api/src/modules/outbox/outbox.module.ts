import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import {
  ORDER_EVENTS,
  ORDER_EVENT_WORKER,
  queueProvider,
  workerProvider,
} from './order-events';
import { OutboxWriter } from './outbox.writer';
import { OutboxRepository } from './outbox.repository';
import { OutboxRelay } from './outbox.relay';

@Module({
  providers: [
    OutboxWriter,
    OutboxRepository,
    OutboxRelay,
    queueProvider,
    workerProvider,
  ],
  exports: [OutboxWriter],
})
export class OutboxModule implements OnModuleDestroy {
  constructor(
    @Inject(ORDER_EVENTS) private readonly queue: Queue,
    @Inject(ORDER_EVENT_WORKER) private readonly worker: Worker,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
  }
}
