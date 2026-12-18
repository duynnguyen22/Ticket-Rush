import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { ORDER_EVENTS, queueProvider, OrderEvents } from './order-events';
import { OutboxWriter } from './outbox.writer';
import { OutboxRepository } from './outbox.repository';
import { OutboxRelay } from './outbox.relay';

@Module({
  providers: [
    OutboxWriter,
    OutboxRepository,
    OutboxRelay,
    queueProvider,
    OrderEvents,
  ],
  exports: [OutboxWriter, OrderEvents],
})
export class OutboxModule implements OnModuleDestroy {
  constructor(@Inject(ORDER_EVENTS) private readonly queue: Queue) {}

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
  }
}
