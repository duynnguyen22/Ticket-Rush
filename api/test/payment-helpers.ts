import { createHmac } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import request from 'supertest';
import { AppConfigService } from '../src/config/app-config.service';
import { bodyOf, TestContext } from './helpers';

/** Route real mock callbacks back to this test app, never to a developer's API. */
export async function listenForPayments(ctx: TestContext) {
  await ctx.app.listen(0, '127.0.0.1');
  const port = Number(new URL(await ctx.app.getUrl()).port);
  jest
    .spyOn(ctx.app.get(AppConfigService), 'port', 'get')
    .mockReturnValue(port);
}

export async function initiate(
  ctx: TestContext,
  orderId: string,
  token: string,
) {
  const res = await request(ctx.app.getHttpServer())
    .post(`/orders/${orderId}/payments`)
    .auth(token, { type: 'bearer' })
    .expect(201);
  expect(res.body).toMatchObject({ orderId, status: 'PENDING' });
  return bodyOf<{ paymentId: string }>(res).paymentId;
}

export function webhook(
  ctx: TestContext,
  paymentId: string,
  options: { invalid?: boolean; capturedAt?: string } = {},
) {
  const body = JSON.stringify(
    { paymentId, eventId: `mock-${paymentId}`, capturedAt: options.capturedAt },
    null,
    2,
  );
  const secret = ctx.app.get(AppConfigService).paymentWebhookSecret;
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  return request(ctx.app.getHttpServer())
    .post('/payments/webhook')
    .set('Content-Type', 'application/json')
    .set('X-Signature', options.invalid ? '0'.repeat(64) : signature)
    .send(body);
}

export async function confirmed(ctx: TestContext, id: string) {
  for (let i = 0; i < 100; i++) {
    const payment = await ctx.prisma.payment.findUniqueOrThrow({
      where: { id },
    });
    if (payment.status === 'SUCCEEDED' && payment.confirmedAt) return payment;
    await delay(30);
  }
  throw new Error(`Payment ${id} did not settle`);
}
