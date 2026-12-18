import { setTimeout as delay } from 'node:timers/promises';
import { confirmed, initiate, listenForPayments } from './payment-helpers';
import Redis from 'ioredis';
import request from 'supertest';
import {
  EVENT_CACHE,
  type EventCache,
} from '../src/modules/events/event-cache';
import { EventCatalogService } from '../src/modules/events/event-catalog.service';
import { HoldExpiryService } from '../src/modules/orders/hold-expiry.service';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

describe('Event summary cache (e2e)', () => {
  let ctx: TestContext;
  let redis: Redis;
  let token: string;
  let eventId: string;
  let seatIds: string[];
  const http = () => request(ctx.app.getHttpServer());
  const post = (path: string) =>
    http().post(path).auth(token, { type: 'bearer' });
  const key = () => 'event:summary:' + eventId;

  beforeAll(async () => {
    ctx = await createTestApp();
    await listenForPayments(ctx);
    redis = ctx.app.get(REDIS_CLIENT);
    await resetDatabase(ctx.prisma);
    const organizerId = await createUser(
      ctx.prisma,
      'org@cache.test',
      'ORGANIZER',
    );
    await createUser(ctx.prisma, 'buyer@cache.test', 'BUYER');
    token = await loginAs(ctx, 'buyer@cache.test');
    await seedEvent(organizerId);
  });
  afterAll(() => ctx.app.close());

  async function seedEvent(organizerId: string): Promise<void> {
    const event = await ctx.prisma.event.create({
      data: {
        organizer: { connect: { id: organizerId } },
        title: 'Cache',
        status: 'PUBLISHED',
        startsAt: new Date(Date.now() + 3600000),
        endsAt: new Date(Date.now() + 7200000),
        venue: { create: { name: 'Hall', address: '1 St', city: 'HCMC' } },
        seats: {
          create: ['1', '2', '3'].map((seatNumber) => ({
            section: 'A',
            rowLabel: '1',
            seatNumber,
            price: 100n,
          })),
        },
      },
      include: { seats: true },
    });
    eventId = event.id;
    seatIds = event.seats.map((s) => s.id);
  }

  async function available(): Promise<number> {
    const res = await http()
      .get('/events/' + eventId)
      .expect(200);
    expect(await redis.ttl(key())).toBeGreaterThan(0);
    return bodyOf<{ availableSeats: number }>(res).availableSeats;
  }

  async function hold(index: number): Promise<string> {
    const res = await post('/orders')
      .send({ seatIds: [seatIds[index]] })
      .expect(201);
    return bodyOf<{ id: string }>(res).id;
  }

  it('coalesces a cold burst and serves the next read from Redis', async () => {
    const cache = ctx.app.get<EventCache>(EVENT_CACHE);
    const snapshot = await ctx.app
      .get(EventCatalogService)
      .getPublished(eventId);
    await cache.invalidate(eventId);
    const load = jest.fn(() => Promise.resolve(snapshot));
    await Promise.all(
      Array.from({ length: 20 }, () => cache.remember(eventId, load)),
    );
    expect(await cache.remember(eventId.toUpperCase(), load)).toEqual(snapshot);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('cannot restore an old snapshot after a concurrent invalidation', async () => {
    const cache = ctx.app.get<EventCache>(EVENT_CACHE);
    const snapshot = await ctx.app
      .get(EventCatalogService)
      .getPublished(eventId);
    await cache.invalidate(eventId);
    await cache.remember(eventId, async () => {
      await cache.invalidate(eventId);
      return snapshot;
    });
    expect(await redis.exists(key())).toBe(0);
  });

  it('invalidates the cached details when an organizer edits the event', async () => {
    const organizer = await loginAs(ctx, 'org@cache.test');
    await available();
    const path = '/events/' + eventId;
    await http()
      .patch(path)
      .auth(organizer, { type: 'bearer' })
      .send({ title: 'Updated' })
      .expect(200);
    const res = await http().get(path).expect(200);
    expect(bodyOf<{ title: string }>(res).title).toBe('Updated');
  });

  it('serves event details from Postgres when Redis disconnects', async () => {
    const isolated = await createTestApp();
    try {
      isolated.app.get<Redis>(REDIS_CLIENT).disconnect();
      const res = await request(isolated.app.getHttpServer())
        .get('/events/' + eventId)
        .expect(200);
      expect(bodyOf<{ id: string }>(res).id).toBe(eventId);
    } finally {
      await isolated.app.close();
    }
  });

  it('refreshes availableSeats immediately after a purchase', async () => {
    const before = await available();
    const id = await hold(0);
    expect(await available()).toBe(before - 1);
    await confirmed(ctx, await initiate(ctx, id, token));
    for (let i = 0; i < 50 && (await redis.exists(key())); i++) await delay(10);
    expect(await redis.exists(key())).toBe(0);
    expect(await available()).toBe(before - 1);
  });

  it('invalidates when held and again on cancel', async () => {
    const before = await available();
    const id = await hold(1);
    expect(await available()).toBe(before - 1);
    await post('/orders/' + id + '/cancel').expect(200);
    expect(await available()).toBe(before);
  });

  it('refreshes after the expiry job releases a hold', async () => {
    const id = await hold(2);
    const held = await available();
    await ctx.prisma.order.update({
      where: { id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await ctx.app.get(HoldExpiryService).tick();
    expect(await available()).toBe(held + 1);
  });
});
