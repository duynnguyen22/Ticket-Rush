import { PaymentReconciler } from '../src/modules/payments/payment-reconciler';
import { Queue } from 'bullmq';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { AppConfigService } from '../src/config/app-config.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { ConfirmationConsumer } from '../src/modules/payments/confirmation.consumer';
import { seedCheckout } from './checkout-fixture';
import { bodyOf, createTestApp, TestContext } from './helpers';
import { confirmed, initiate, webhook } from './payment-helpers';

describe('Payment recovery (Postgres and Redis)', () => {
  let ctx: TestContext;
  let token: string;
  let seatIds: string[];
  let confirmation: Queue;
  let mock: Queue;
  const post = (path: string) =>
    request(ctx.app.getHttpServer()).post(path).auth(token, { type: 'bearer' });
  const sweep = (now?: Date) =>
    ctx.app.get(OrdersService).releaseExpiredHolds(now);
  async function start(index: number) {
    const res = await post('/orders')
      .send({ seatIds: [seatIds[index]] })
      .expect(201);
    const { id } = bodyOf<{ id: string }>(res);
    return { id, paymentId: await initiate(ctx, id, token) };
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    ({ token, seatIds } = await seedCheckout(ctx));
    const options = {
      prefix: `bull-test-${process.pid}`,
      connection: { url: ctx.app.get(AppConfigService).redisUrl },
    };
    mock = new Queue('mock-webhook', options);
    confirmation = new Queue('payment-confirmation', options);
    await Promise.all([mock.pause(), confirmation.pause()]);
  });
  beforeEach(async () => {
    await confirmation.pause();
    await confirmation.drain();
  });
  afterAll(async () => {
    await Promise.all([mock.close(), confirmation.close()]);
    await ctx.app.close();
  });

  it('prevents cancellation and expiry while awaiting a callback, with bounded grace', async () => {
    const { id } = await start(0);
    await post('/orders/' + id + '/cancel').expect(409);
    await ctx.prisma.order.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await sweep()).toBe(0);
    expect(await sweep(new Date(Date.now() + 660000))).toBe(1);
  });

  it('settles an on-time capture after the deadline despite cancel and expiry races', async () => {
    const { id, paymentId } = await start(1);
    const capturedAt = new Date().toISOString();
    await delay(5);
    await ctx.prisma.order.update({
      where: { id },
      data: { expiresAt: new Date() },
    });
    await delay(10);
    await Promise.all([
      webhook(ctx, paymentId, { capturedAt }).expect(200),
      post('/orders/' + id + '/cancel').expect(409),
      sweep(),
    ]);
    await webhook(ctx, paymentId).expect(200);
    expect(
      await ctx.prisma.payment.findUnique({ where: { id: paymentId } }),
    ).toMatchObject({
      paidAt: new Date(capturedAt),
      status: 'SUCCEEDED',
      confirmedAt: null,
    });
    const later = new Date(Date.now() + 660000);
    await Promise.all([
      post('/orders/' + id + '/cancel').expect(409),
      sweep(later),
    ]);
    const confirm = () => ctx.app.get(ConfirmationConsumer).process(paymentId);
    await Promise.all([
      confirm(),
      confirm(),
      sweep(later),
      post('/orders/' + id + '/cancel').expect(409),
    ]);
    expect(await ctx.prisma.order.findUnique({ where: { id } })).toMatchObject({
      status: 'PAID',
    });
    expect(
      await ctx.prisma.seat.findUnique({ where: { id: seatIds[1] } }),
    ).toMatchObject({ status: 'SOLD' });
    expect(
      await ctx.prisma.outboxEvent.count({ where: { aggregateId: id } }),
    ).toBe(1);
  });

  it('keeps the original deadline while the seat is protected during grace', async () => {
    const { id, paymentId } = await start(5);
    await ctx.prisma.order.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 100) },
    });
    await webhook(ctx, paymentId).expect(200);
    await ctx.app.get(ConfirmationConsumer).process(paymentId);
    expect((await confirmed(ctx, paymentId)).needsReview).toBe(true);
    expect(await sweep()).toBe(1);
    expect(await ctx.prisma.order.findUnique({ where: { id } })).toMatchObject({
      status: 'EXPIRED',
    });
  });

  it('protects the pending payment at the database boundary and scopes event ids by provider', async () => {
    const { id } = await start(4);
    const data = { orderId: id, provider: 'other', amount: 100000n };
    await expect(ctx.prisma.payment.create({ data })).rejects.toMatchObject({
      code: 'P2002',
    });
    const failed = {
      ...data,
      status: 'FAILED' as const,
      providerEventId: 'shared-id',
    };
    await ctx.prisma.payment.create({ data: failed });
    await ctx.prisma.payment.create({ data: { ...failed, provider: 'mock' } });
    await expect(
      ctx.prisma.payment.create({ data: failed }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('reconciles a lost job and an exhausted job once across competing scans', async () => {
    const lost = await start(2);
    const failed = await start(3);
    for (const { paymentId } of [lost, failed]) {
      await webhook(ctx, paymentId).expect(200);
      const job = await confirmation.getJob(paymentId);
      expect(job?.opts.attempts).toBeGreaterThanOrEqual(9);
      await job!.remove();
    }
    const dlq = new Queue('payments-dlq', {
      prefix: confirmation.opts.prefix,
      connection: { url: ctx.app.get(AppConfigService).redisUrl },
    });
    const spy = jest
      .spyOn(ctx.app.get(ConfirmationConsumer), 'process')
      .mockRejectedValueOnce(new Error('DB unavailable'));
    try {
      await confirmation.add(
        'payment-confirmation',
        { id: failed.paymentId },
        { jobId: failed.paymentId, attempts: 1 },
      );
      await confirmation.resume();
      const key = 'payment-confirmation-' + failed.paymentId;
      for (let i = 0; i < 100 && !(await dlq.getJob(key)); i++) await delay(20);
      expect(await dlq.getJob(key)).toBeDefined();
      const reconciler = ctx.app.get(PaymentReconciler);
      expect(await reconciler.tick()).toBe(0);
      const now = new Date(Date.now() + 61_000);
      const counts = await Promise.all([
        reconciler.tick(now),
        reconciler.tick(now),
      ]);
      // SKIP LOCKED may distribute the two rows across both scans.
      expect(counts[0] + counts[1]).toBe(2);
      for (const { id, paymentId } of [lost, failed]) {
        expect((await confirmed(ctx, paymentId)).needsReview).toBe(false);
        expect(
          await ctx.prisma.outboxEvent.count({ where: { aggregateId: id } }),
        ).toBe(1);
      }
      expect(await reconciler.tick(new Date(Date.now() + 660000))).toBe(0);
    } finally {
      spy.mockRestore();
      await dlq.close();
    }
  });
});
