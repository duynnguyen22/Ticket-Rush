import request from 'supertest';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../src/redis/redis.constants';
import { AppConfigService } from '../src/config/app-config.service';
import { UserRole } from '../src/generated/prisma/enums';
import { Admitter } from '../src/modules/waiting-room/admitter';
import { QueueResponseDto } from '../src/modules/waiting-room/queue-response.dto';
process.env.WAITING_ROOM_ENABLED = 'true';

import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

describe('Waiting room (real Redis + Postgres)', () => {
  let ctx: TestContext;
  let buyer: string;
  let other: string;
  let event: { id: string; seats: { id: string }[] };
  let rivalSeat: string;
  const http = () => request(ctx.app.getHttpServer());
  const join = (token: string) =>
    http()
      .post(`/events/${event.id}/queue`)
      .auth(token, { type: 'bearer' })
      .expect(200);
  const poll = (token: string) =>
    http()
      .get(`/events/${event.id}/queue`)
      .auth(token, { type: 'bearer' })
      .expect(200);
  const place = (token: string, seatId: string) =>
    http()
      .post('/orders')
      .auth(token, { type: 'bearer' })
      .send({ seatIds: [seatId] });

  function createEvent(organizerId: string) {
    return ctx.prisma.event.create({
      data: {
        title: 'Flash sale',
        organizer: { connect: { id: organizerId } },
        status: 'PUBLISHED',
        startsAt: new Date(Date.now() + 60000),
        endsAt: new Date(Date.now() + 120000),
        venue: { create: { name: 'Hall', address: '1 Test', city: 'HCMC' } },
        seats: {
          create: ['1', '2'].map((seatNumber) => ({
            section: 'A',
            rowLabel: '1',
            seatNumber,
            price: 100n,
          })),
        },
      },
      include: { seats: true },
    });
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.prisma);
    const config = ctx.app.get(AppConfigService);
    jest.spyOn(config, 'waitingRoomAdmitPerMinute', 'get').mockReturnValue(60);
    const organizer = await createUser(
      ctx.prisma,
      'org@e2e.test',
      UserRole.ORGANIZER,
    );
    await createUser(ctx.prisma, 'buyer@e2e.test', UserRole.BUYER);
    await createUser(ctx.prisma, 'other@e2e.test', UserRole.BUYER);
    buyer = await loginAs(ctx, 'buyer@e2e.test');
    other = await loginAs(ctx, 'other@e2e.test');
    event = await createEvent(organizer);
    rivalSeat = (await createEvent(organizer)).seats[0].id;
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await ctx.app.close();
  });

  it('bounds Redis commands to one poll interval', () => {
    expect(ctx.app.get<Redis>(REDIS_CLIENT).options).toMatchObject({
      commandTimeout: 2000,
    });
  });

  it('denies missing tokens with join instructions', async () => {
    const details = await http()
      .get('/events/' + event.id)
      .expect(200);
    expect(details.body).toMatchObject({ waitingRoomEnabled: true });
    const res = await place(buyer, event.seats[0].id).expect(403);
    expect(bodyOf<{ message: string }>(res).message).toMatch(/join the queue/i);
  });

  it('preserves FIFO rank and grants just one slot across concurrent ticks', async () => {
    const first = {
      position: 1,
      admitted: false,
      admissionToken: null,
      expiresAt: null,
    };
    expect((await join(buyer)).body).toEqual(first);
    expect((await join(other)).body).toEqual({ ...first, position: 2 });
    expect((await join(buyer)).body).toEqual(first);
    const admitter = ctx.app.get(Admitter);
    await Promise.all([admitter.tick(), admitter.tick()]);
    expect((await poll(other)).body).toEqual(first);
    const grant = bodyOf<QueueResponseDto>(await poll(buyer));
    expect(grant).toMatchObject({ admitted: true, position: 0 });
    expect(Date.parse(grant.expiresAt!)).toBeGreaterThan(Date.now());
    expect((await join(buyer)).body).toEqual(grant);
    const header = { 'X-Admission-Token': grant.admissionToken! };
    const seat = event.seats[0].id;
    await place(other, seat).set(header).expect(403);
    await place(buyer, rivalSeat).set(header).expect(403);
    const responses = await Promise.all(
      event.seats.map(({ id }) =>
        place(buyer, id).set(header).set('Idempotency-Key', id),
      ),
    );
    expect(responses.map((res) => res.status).sort()).toEqual([201, 403]);
    const winner =
      event.seats[responses.findIndex((res) => res.status === 201)].id;
    await place(buyer, winner)
      .set('Idempotency-Key', winner)
      .expect('Idempotent-Replayed', 'true')
      .expect(201);
    expect((await poll(buyer)).body).toMatchObject({ admitted: false });
    await place(buyer, seat).set(header).expect(403);
    await new Promise((resolve) => setTimeout(resolve, 1050));
    await admitter.tick();
    expect((await poll(other)).body).toMatchObject({
      admitted: true,
      position: 0,
    });
  });
});
