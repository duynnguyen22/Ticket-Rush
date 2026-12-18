import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import type { TestContext } from './helpers';

// Set before loading AppModule so both API instances boot with the same policy.
process.env.THROTTLE_ENABLED = 'true';
process.env.THROTTLE_USER_LIMIT = '2';
process.env.THROTTLE_IP_LIMIT = '6';
process.env.THROTTLE_TTL_SECONDS = '60';

import {
  bodyOf,
  ErrorBody,
  createTestApp,
  createUser,
  loginAs,
  PASSWORD,
  resetDatabase,
} from './helpers';

describe('Shared rate limits (e2e)', () => {
  let first: TestContext;
  let second: TestContext;
  let redis: Redis;
  const http = (ctx: TestContext) => request(ctx.app.getHttpServer());
  const ipKey = 'throttle:test:ip:127.0.0.1';
  const email = randomUUID() + '@rate.test';

  beforeAll(async () => {
    first = await createTestApp();
    second = await createTestApp();
    redis = first.app.get(REDIS_CLIENT);
    await resetDatabase(first.prisma);
    await createUser(first.prisma, email, 'BUYER');
  });

  beforeEach(async () => {
    await redis.del(ipKey);
  });
  afterAll(async () => {
    await redis.del(ipKey);
    await Promise.all([first.app.close(), second.app.close()]);
  });

  it('counts one IP across routes and instances, even before JWT verification', async () => {
    await http(first).post('/orders').expect(401);
    await Promise.all(
      Array.from({ length: 5 }, () => http(first).get('/health').expect(200)),
    );
    expect(await redis.get(ipKey)).toBe('6');
    expect(await redis.ttl(ipKey)).toBeGreaterThan(0);
    await http(second).get('/events').expect(429);
  });

  it('limits login by normalized email across instances with the global error format', async () => {
    const login = (ctx: TestContext, address: string) =>
      http(ctx)
        .post('/auth/login')
        .send({ email: address, password: PASSWORD });
    const unknown = randomUUID() + '@rate.test';
    await login(first, unknown).expect(401);
    await login(first, unknown.toUpperCase()).expect(401);
    const digest = createHash('sha256')
      .update('127.0.0.1:' + unknown)
      .digest('hex');
    expect(
      await redis.get('throttle:test:AuthController:login:' + digest),
    ).toBe('2');
    const res = await login(second, unknown).expect(429);
    const body = bodyOf<ErrorBody>(res);
    expect(typeof body.message).toBe('string');
    expect(typeof body.timestamp).toBe('string');
    expect(body).toMatchObject({
      statusCode: 429,
      error: 'Too Many Requests',
      path: '/auth/login',
    });
    await login(second, randomUUID() + '@rate.test').expect(401);
  });

  it('limits joins separately from two-second polls', async () => {
    const token = await loginAs(first, email);
    const path = '/events/' + randomUUID() + '/queue';
    const auth = { Authorization: 'Bearer ' + token };
    await http(first).post(path).set(auth).expect(404);
    await http(second).post(path).set(auth).expect(404);
    await http(first).post(path).set(auth).expect(429);
    await redis.del(ipKey);
    for (let i = 0; i < 3; i++)
      await http(second).get(path).set(auth).expect(200);
  });

  it('checks the webhook signature even after exhausting the IP budget', async () => {
    await redis.set(ipKey, '6', 'EX', 60);
    for (let i = 0; i < 3; i++)
      await http(first)
        .post('/payments/webhook')
        .send({ paymentId: randomUUID(), eventId: randomUUID() })
        .expect(401);
    expect(await redis.get(ipKey)).toBe('6');
  });

  it('shares the order budget per authenticated buyer and separates payment attempts', async () => {
    const token = await loginAs(first, email);
    const post = (ctx: TestContext, path = '/orders') =>
      http(ctx).post(path).auth(token, { type: 'bearer' }).send({});
    await post(first).expect(400);
    await post(second).expect(400);
    await post(first).expect(429);
    const pay = (ctx: TestContext) =>
      post(ctx, '/orders/' + randomUUID() + '/payments');
    await redis.del(ipKey);
    await pay(first).expect(404);
    await pay(second).expect(404);
    await pay(first).expect(429);
  });
});
