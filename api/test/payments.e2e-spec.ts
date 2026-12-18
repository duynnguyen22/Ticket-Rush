import { Queue } from 'bullmq';
import { toDataURL } from 'qrcode';
import { createHmac, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { AppConfigService } from '../src/config/app-config.service';
import { OutboxWriter } from '../src/modules/outbox/outbox.writer';
import {
  PAYMENT_QUEUES,
  type PaymentQueuePort,
} from '../src/modules/payments/payment-queues';
import request from 'supertest';
import { HoldExpiryService } from '../src/modules/orders/hold-expiry.service';
import { seedCheckout } from './checkout-fixture';
import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  TestContext,
} from './helpers';
import {
  confirmed,
  initiate,
  listenForPayments,
  webhook,
} from './payment-helpers';

interface OrderBody {
  id: string;
}

describe('Signed payments (e2e)', () => {
  let ctx: TestContext;
  let token: string;
  let seatIds: string[];
  const http = () => request(ctx.app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const createOrder = (seats: string[]) =>
    http().post('/orders').set(auth()).send({ seatIds: seats });

  beforeAll(async () => {
    ctx = await createTestApp();
    await listenForPayments(ctx);
    ({ token, seatIds } = await seedCheckout(ctx));
  });

  afterAll(() => ctx.app.close());

  it('duplicate starts and signed webhooks create one capture and one PAID transition', async () => {
    const { id } = bodyOf<OrderBody>(
      await createOrder([seatIds[6]]).expect(201),
    );
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => initiate(ctx, id, token)),
    );
    expect(new Set(ids).size).toBe(1);
    const paymentId = ids[0];
    await Promise.all(
      Array.from({ length: 5 }, () => webhook(ctx, paymentId).expect(200)),
    );
    const payment = await confirmed(ctx, paymentId);
    expect(payment.needsReview).toBe(false);
    expect(payment.providerEventId).toBe(`mock-${paymentId}`);
    expect(await ctx.prisma.payment.count({ where: { orderId: id } })).toBe(1);
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id } });
    expect(order.status).toBe('PAID');
    await webhook(ctx, paymentId).expect(200);
    expect(await ctx.prisma.order.findUniqueOrThrow({ where: { id } })).toEqual(
      order,
    );

    const ticket = await http()
      .get(`/orders/${id}/ticket`)
      .set(auth())
      .expect(200);
    const { qrDataUrl, ...details } = bodyOf<{ qrDataUrl: string }>(ticket);
    expect(qrDataUrl).toMatch(/^data:image\/png;base64,iVBOR/);
    const code = `ticket:v1:${id}`;
    const secret = ctx.app.get(AppConfigService).ticketSigningSecret;
    const signature = createHmac('sha256', secret)
      .update(code)
      .digest('base64url');
    expect(qrDataUrl).toBe(await toDataURL(`${code}.${signature}`));
    expect(details).toEqual({
      orderId: id,
      eventTitle: 'Checkout event',
      seats: [{ section: 'A', rowLabel: '1', seatNumber: '7' }],
    });
  });

  it('retries the full sale if writing OrderPaid fails', async () => {
    const { id } = bodyOf<OrderBody>(
      await createOrder([seatIds[0]]).expect(201),
    );
    const writer = ctx.app.get(OutboxWriter);
    const write = writer.orderPaid.bind(writer);
    const publish = jest
      .spyOn(writer, 'orderPaid')
      .mockImplementationOnce(async (tx, orderId) => {
        await write(tx, orderId);
        throw new Error('rollback after outbox insert');
      });
    try {
      await confirmed(ctx, await initiate(ctx, id, token));
      expect(publish).toHaveBeenCalledTimes(2);
      expect(
        await ctx.prisma.outboxEvent.count({
          where: { aggregateId: id, type: 'OrderPaid' },
        }),
      ).toBe(1);
      expect(
        await ctx.prisma.order.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({ status: 'PAID' });
    } finally {
      publish.mockRestore();
    }
  });

  it('rejects an invalid signature before recording an event', async () => {
    const { id } = bodyOf<OrderBody>(
      await createOrder([seatIds[7]]).expect(201),
    );
    const paymentId = await initiate(ctx, id, token);
    await webhook(ctx, paymentId, { invalid: true }).expect(401);
    const payment = await ctx.prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    expect(payment.providerEventId).toBeNull();
    await confirmed(ctx, paymentId);
  });

  it('flags a late capture without selling a seat now held by another order', async () => {
    const { id } = bodyOf<OrderBody>(
      await createOrder([seatIds[8]]).expect(201),
    );
    const paymentId = await initiate(ctx, id, token);
    await ctx.prisma.order.update({
      where: { id },
      data: { expiresAt: new Date(0) },
    });
    await ctx.app.get(HoldExpiryService).tick();
    await createOrder([seatIds[8]]).expect(201);
    await webhook(ctx, paymentId).expect(200);
    expect((await confirmed(ctx, paymentId)).needsReview).toBe(true);
    const order = await ctx.prisma.order.findUniqueOrThrow({ where: { id } });
    expect(order.status).toBe('EXPIRED');
    expect(
      await ctx.prisma.outboxEvent.count({ where: { aggregateId: id } }),
    ).toBe(0);
    const seat = await ctx.prisma.seat.findUniqueOrThrow({
      where: { id: seatIds[8] },
    });
    expect(seat.status).toBe('HELD');
    await http().get(`/orders/${id}/ticket`).set(auth()).expect(409);
    await http().get('/payments/review').set(auth()).expect(403);
    await createUser(ctx.prisma, 'admin@e2e.test', 'ADMIN');
    const admin = await loginAs(ctx, 'admin@e2e.test');
    const res = await http()
      .get('/payments/review')
      .auth(admin, { type: 'bearer' })
      .expect(200);
    expect(res.body).toEqual([
      expect.objectContaining({ id: paymentId, orderId: id }),
    ]);
  });

  it('dead-letters an undeliverable ticket after four attempts', async () => {
    const options = {
      connection: { url: ctx.app.get(AppConfigService).redisUrl },
      prefix: `bull-test-${process.pid}`,
    };
    const email = new Queue('email', options);
    const dlq = new Queue('payments-dlq', options);
    const id = randomUUID();
    try {
      await ctx.app.get<PaymentQueuePort>(PAYMENT_QUEUES).enqueue('email', id);
      for (let i = 0; i < 120 && !(await dlq.getJob(`email-${id}`)); i++)
        await delay(100);
      expect((await email.getJob(id))?.attemptsMade).toBe(4);
      expect((await dlq.getJob(`email-${id}`))?.data).toMatchObject({
        id,
        reason: 'Order not found',
      });
    } finally {
      await Promise.all([email.close(), dlq.close()]);
    }
  }, 15000);
});
