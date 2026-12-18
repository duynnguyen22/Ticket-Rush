import request from 'supertest';
import { EventStatus, UserRole } from '../src/generated/prisma/enums';
import { HoldExpiryService } from '../src/modules/orders/hold-expiry.service';
import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

interface OrderBody {
  id: string;
  status: string;
  expiresAt: string | null;
  items: { seatId: string }[];
}

/** Week 6: holds expire, the order state machine holds, retries never double-order. */
describe('Checkout: holds, state machine, idempotency (e2e)', () => {
  let ctx: TestContext;
  let token: string;
  let seatIds: string[];
  const http = () => request(ctx.app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });

  function createOrder(seats: string[], key?: string): request.Test {
    const req = http().post('/orders').set(auth());
    if (key) req.set('Idempotency-Key', key);
    return req.send({ seatIds: seats });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.prisma);
    const organizerId = await createUser(
      ctx.prisma,
      'organizer@e2e.test',
      UserRole.ORGANIZER,
    );
    await createUser(ctx.prisma, 'buyer@e2e.test', UserRole.BUYER);
    const venue = await ctx.prisma.venue.create({
      data: { name: 'E2E Hall', address: '1 Test St', city: 'HCMC' },
    });
    const startsAt = new Date(Date.now() + 10 * 24 * 3600 * 1000);
    const event = await ctx.prisma.event.create({
      data: {
        title: 'Checkout event',
        status: EventStatus.PUBLISHED,
        venueId: venue.id,
        organizerId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600_000),
        seats: {
          create: ['1', '2', '3', '4', '5', '6'].map((seatNumber) => ({
            section: 'A',
            rowLabel: '1',
            seatNumber,
            price: 100_000n,
          })),
        },
      },
      include: { seats: { orderBy: { seatNumber: 'asc' } } },
    });
    seatIds = event.seats.map((seat) => seat.id);
    token = await loginAs(ctx, 'buyer@e2e.test');
  });

  afterAll(() => ctx.app.close());

  async function seatStatus(seatId: string): Promise<string> {
    const seat = await ctx.prisma.seat.findUniqueOrThrow({
      where: { id: seatId },
    });
    return seat.status;
  }

  it('holds the seats as a PENDING order with a 10-minute expiry, then pay -> PAID and SOLD', async () => {
    const res = await createOrder([seatIds[0]]).expect(201);
    const order = bodyOf<OrderBody>(res);
    expect(order.status).toBe('PENDING');
    const ttlMs = new Date(order.expiresAt!).getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(9 * 60_000);
    expect(ttlMs).toBeLessThanOrEqual(10 * 60_000);
    expect(await seatStatus(seatIds[0])).toBe('HELD');

    const paid = await http().post(`/orders/${order.id}/pay`).set(auth());
    expect(paid.status).toBe(200);
    expect(bodyOf<OrderBody>(paid).status).toBe('PAID');
    expect(await seatStatus(seatIds[0])).toBe('SOLD');

    await http().post(`/orders/${order.id}/pay`).set(auth()).expect(409);
    expect(
      await ctx.prisma.outboxEvent.count({
        where: { aggregateId: order.id, type: 'OrderPaid' },
      }),
    ).toBe(1);
    await http().post(`/orders/${order.id}/cancel`).set(auth()).expect(409);
  });

  it('cancel releases the hold: seat AVAILABLE again and buyable by a new order', async () => {
    const order = bodyOf<OrderBody>(
      await createOrder([seatIds[1]]).expect(201),
    );
    await createOrder([seatIds[1]]).expect(409);
    const cancelled = await http()
      .post(`/orders/${order.id}/cancel`)
      .set(auth())
      .expect(200);
    expect(bodyOf<OrderBody>(cancelled).status).toBe('CANCELLED');
    expect(await seatStatus(seatIds[1])).toBe('AVAILABLE');
    await http().post(`/orders/${order.id}/pay`).set(auth()).expect(409);
    await createOrder([seatIds[1]]).expect(201);
  });

  it('the release job expires lapsed holds; paying an expired order is a 409', async () => {
    const order = bodyOf<OrderBody>(
      await createOrder([seatIds[2]]).expect(201),
    );
    await ctx.prisma.order.update({
      where: { id: order.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await http().post(`/orders/${order.id}/pay`).set(auth()).expect(409);

    await ctx.app.get(HoldExpiryService).tick();
    const expired = bodyOf<OrderBody>(
      await http().get(`/orders/${order.id}`).set(auth()).expect(200),
    );
    expect(expired.status).toBe('EXPIRED');
    expect(expired.items).toEqual([]);
    expect(await seatStatus(seatIds[2])).toBe('AVAILABLE');
    await createOrder([seatIds[2]]).expect(201);
  });

  it('Idempotency-Key: 5 parallel identical requests create exactly 1 order', async () => {
    const key = 'double-click-7f3a';
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => createOrder([seatIds[3]], key)),
    );
    const statuses = responses.map((res) => res.status).sort();
    expect(statuses[0]).toBe(201);
    expect(statuses.slice(1).every((s) => s === 201 || s === 409)).toBe(true);
    const orders = await ctx.prisma.order.count({
      where: { items: { some: { seatId: seatIds[3] } } },
    });
    expect(orders).toBe(1);

    const first = responses.find((res) => res.status === 201)!;
    const retry = await createOrder([seatIds[3]], key).expect(201);
    expect(retry.body).toEqual(first.body);
    expect(retry.get('Idempotent-Replayed')).toBe('true');

    await createOrder([seatIds[4]], key).expect(422);
  });

  it('a failed request frees its key, and bad keys are rejected', async () => {
    const key = 'retry-after-failure';
    await createOrder(['00000000-0000-0000-0000-000000000000'], key).expect(
      404,
    );
    await createOrder([seatIds[5]], key).expect(201);
    await createOrder([seatIds[5]], 'x'.repeat(256)).expect(400);
  });
});
