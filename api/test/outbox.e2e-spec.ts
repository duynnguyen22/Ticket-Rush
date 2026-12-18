import {
  PAYMENT_QUEUES,
  type PaymentQueuePort,
} from '../src/modules/payments/payment-queues';
import { Logger } from '@nestjs/common';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { ORDER_EVENTS } from '../src/modules/outbox/order-events';
import { OutboxRelay } from '../src/modules/outbox/outbox.relay';
import type { OrderEvent } from '../src/modules/outbox/outbox.repository';
import { OutboxWriter } from '../src/modules/outbox/outbox.writer';
import { createTestApp, resetDatabase, TestContext } from './helpers';

describe('Outbox (real Postgres + BullMQ)', () => {
  let first: TestContext;
  let second: TestContext;
  let writer: OutboxWriter;
  const orderId = randomUUID();

  beforeAll(async () => {
    first = await createTestApp();
    second = await createTestApp();
    await resetDatabase(first.prisma);
    writer = first.app.get(OutboxWriter);
  });

  afterAll(async () => {
    await Promise.all([first.app.close(), second.app.close()]);
  });

  const enqueue = jest.fn();
  beforeEach(() => {
    enqueue.mockReset();
    for (const ctx of [first, second])
      jest
        .spyOn(ctx.app.get<PaymentQueuePort>(PAYMENT_QUEUES), 'enqueue')
        .mockImplementation(enqueue);
  });
  afterEach(() => jest.restoreAllMocks());

  it('discards the event if the calling transaction rolls back', async () => {
    await expect(
      first.prisma.$transaction(async (tx) => {
        await writer.orderPaid(tx, orderId);
        expect(await tx.outboxEvent.count()).toBe(1);
        throw new Error('abort payment');
      }),
    ).rejects.toThrow('abort payment');
    expect(await first.prisma.outboxEvent.count()).toBe(0);
  });

  it('publishes only once across two relays and records redelivery once', async () => {
    await first.prisma.$transaction((tx) => writer.orderPaid(tx, orderId));
    const queues = [first, second].map((ctx) =>
      ctx.app.get<Queue<OrderEvent>>(ORDER_EVENTS),
    );
    const adds = queues.map((queue) => jest.spyOn(queue, 'add'));
    const counts = await Promise.all(
      [first, second].map((ctx) => ctx.app.get(OutboxRelay).tick()),
    );
    expect(counts.sort()).toEqual([0, 1]);
    expect(adds.flatMap((spy) => spy.mock.calls)).toHaveLength(1);
    const row = await first.prisma.outboxEvent.findFirstOrThrow();
    expect(row).toMatchObject({
      attempts: 1,
      type: 'OrderPaid',
      payload: { orderId },
    });
    expect(row.publishedAt).not.toBeNull();
    const job = await queues[0].getJob(row.id);
    if (!job) throw new Error('Missing OrderPaid job');
    expect(job.name).toBe('OrderPaid');
    await eventually(() => job.isCompleted());
    const duplicate = await queues[0].add('OrderPaid', job.data);
    await eventually(
      async () => (await job.isCompleted()) && (await duplicate.isCompleted()),
    );
    expect(enqueue.mock.calls).toEqual([['email', orderId]]);
    expect(
      await first.prisma.orderEventReceipt.count({
        where: { eventId: row.id },
      }),
    ).toBe(1);
  });

  it('retries failed email scheduling before acknowledging OrderPaid', async () => {
    const id = randomUUID();
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    enqueue.mockRejectedValueOnce(new Error('email queue unavailable'));
    await first.prisma.$transaction((tx) => writer.orderPaid(tx, id));
    expect(await first.app.get(OutboxRelay).tick()).toBe(1);
    const row = await first.prisma.outboxEvent.findFirstOrThrow({
      where: { aggregateId: id },
    });
    await eventually(
      async () =>
        (await first.prisma.orderEventReceipt.count({
          where: { eventId: row.id },
        })) === 1,
    );
    expect(enqueue.mock.calls).toEqual([
      ['email', id],
      ['email', id],
    ]);
  });

  it('dead-letters exhausted scheduling and republishes only missing receipts', async () => {
    const aggregateId = randomUUID();
    const queue = first.app.get<Queue<OrderEvent>>(ORDER_EVENTS);
    expect(queue.defaultJobOptions.attempts).toBe(10);
    const dlq = new Queue('order-events-dlq', {
      prefix: queue.opts.prefix,
      connection: { url: process.env.REDIS_URL },
    });
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    enqueue.mockRejectedValueOnce(new Error('email unavailable'));
    try {
      await first.prisma.$transaction((tx) =>
        writer.orderPaid(tx, aggregateId),
      );
      const event = await first.prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId },
      });
      await first.prisma.outboxEvent.update({
        where: { id: event.id },
        data: { publishedAt: new Date(0) },
      });
      await queue.add(event.type, event, { jobId: event.id, attempts: 1 });
      await eventually(
        async () => !!(await dlq.getJob('OrderPaid-' + event.id)),
      );
      const receipt = () =>
        first.prisma.orderEventReceipt.findUnique({
          where: { eventId: event.id },
        });
      expect(await receipt()).toBeNull();
      const relay = first.app.get(OutboxRelay);
      expect(await relay.recover()).toBe(1);
      expect(await relay.tick()).toBe(1);
      await eventually(async () => !!(await receipt()));
      expect(await relay.recover(new Date(Date.now() + 900000))).toBe(0);
      expect(enqueue.mock.calls).toEqual([
        ['email', aggregateId],
        ['email', aggregateId],
      ]);
    } finally {
      await dlq.close();
    }
  });

  it('keeps failed publications pending until the next successful tick', async () => {
    const id = randomUUID();
    await first.prisma.$transaction((tx) => writer.orderPaid(tx, id));
    const queue = first.app.get<Queue<OrderEvent>>(ORDER_EVENTS);
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(queue, 'add').mockRejectedValueOnce(new Error('unavailable'));
    const find = () =>
      first.prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: id },
      });
    expect(await first.app.get(OutboxRelay).tick()).toBe(0);
    expect(await find()).toMatchObject({ attempts: 1, publishedAt: null });
    expect(await second.app.get(OutboxRelay).tick()).toBe(1);
    const row = await find();
    expect(row.attempts).toBe(2);
    expect(row.publishedAt).not.toBeNull();
    await eventually(
      async () =>
        (await first.prisma.orderEventReceipt.count({
          where: { eventId: row.id },
        })) === 1,
    );
  });
});

async function eventually(done: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (await done()) return;
    await delay(25);
  }
  throw new Error('BullMQ jobs did not finish');
}
