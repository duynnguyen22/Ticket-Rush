import request from 'supertest';
import { confirmed, initiate, listenForPayments } from './payment-helpers';
import { EventStatus, UserRole } from '../src/generated/prisma/enums';
import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

interface SeatBody {
  id: string;
  rowLabel: string;
  seatNumber: string;
  price: number;
  status: string;
}
interface EventSummaryBody {
  id: string;
  availableSeats: number;
}

const day = 24 * 3600 * 1000;

describe('Catalog and naive buy flow (e2e)', () => {
  let ctx: TestContext;
  let eventId: string;
  let draftId: string;
  let seats: SeatBody[];
  const tokens = { buyer: '', rival: '', organizer: '' };
  const http = () => request(ctx.app.getHttpServer());
  const as = (who: keyof typeof tokens) => ({
    Authorization: `Bearer ${tokens[who]}`,
  });

  async function createEvent(
    status: EventStatus,
    organizerId: string,
    venueId: string,
  ) {
    const startsAt = new Date(Date.now() + 10 * day);
    const event = await ctx.prisma.event.create({
      data: {
        title: `${status} event`,
        status,
        venueId,
        organizerId,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600_000),
        seats: {
          create: ['1', '2', '10'].map((rowLabel) => ({
            section: 'A',
            rowLabel,
            seatNumber: '1',
            price: 750_000n,
          })),
        },
      },
    });
    return event.id;
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    await listenForPayments(ctx);
    await resetDatabase(ctx.prisma);
    const organizerId = await createUser(
      ctx.prisma,
      'organizer@e2e.test',
      UserRole.ORGANIZER,
    );
    await createUser(ctx.prisma, 'buyer@e2e.test', UserRole.BUYER);
    await createUser(ctx.prisma, 'rival@e2e.test', UserRole.BUYER);
    const venue = await ctx.prisma.venue.create({
      data: { name: 'E2E Hall', address: '1 Test St', city: 'HCMC' },
    });
    eventId = await createEvent(EventStatus.PUBLISHED, organizerId, venue.id);
    draftId = await createEvent(EventStatus.DRAFT, organizerId, venue.id);
    for (const who of Object.keys(tokens) as (keyof typeof tokens)[]) {
      tokens[who] = await loginAs(ctx, `${who}@e2e.test`);
    }
  });

  afterAll(() => ctx.app.close());

  it('lists only published events, with seat availability, without a token', async () => {
    const res = await http().get('/events').expect(200);
    const events = bodyOf<EventSummaryBody[]>(res);
    expect(events.map((e) => e.id)).toEqual([eventId]);
    expect(events[0].availableSeats).toBe(3);
    await http().get(`/events/${draftId}`).expect(404);
  });

  it('serves the seat grid sorted numerically; drafts are 404', async () => {
    const res = await http().get(`/events/${eventId}/seats`).expect(200);
    seats = bodyOf<SeatBody[]>(res);
    expect(seats.map((s) => s.rowLabel)).toEqual(['1', '2', '10']);
    expect(seats[0]).toMatchObject({ price: 750000, status: 'AVAILABLE' });
    await http().get(`/events/${draftId}/seats`).expect(404);
  });

  it('only a logged-in BUYER can order', async () => {
    const body = { seatIds: [seats[0].id] };
    await http().post('/orders').send(body).expect(401);
    await http().post('/orders').set(as('organizer')).send(body).expect(403);
  });

  it('buys seats: PENDING hold, then paid -> seats SOLD, availability drops', async () => {
    const res = await http()
      .post('/orders')
      .set(as('buyer'))
      .send({ seatIds: [seats[0].id, seats[1].id] })
      .expect(201);
    expect(res.body).toMatchObject({ status: 'PENDING', totalAmount: 1500000 });
    const held = bodyOf<SeatBody[]>(
      await http().get(`/events/${eventId}/seats`),
    );
    expect(held.map((s) => s.status)).toEqual(['HELD', 'HELD', 'AVAILABLE']);

    const orderId = bodyOf<{ id: string }>(res).id;
    await http()
      .post(`/orders/${orderId}/payments`)
      .set(as('rival'))
      .expect(404);
    await http()
      .post(`/orders/${orderId}/payments`)
      .set(as('organizer'))
      .expect(403);
    await confirmed(ctx, await initiate(ctx, orderId, tokens.buyer));
    await http().get(`/orders/${orderId}/ticket`).set(as('rival')).expect(404);
    const grid = bodyOf<SeatBody[]>(
      await http().get(`/events/${eventId}/seats`),
    );
    expect(grid.map((s) => s.status)).toEqual(['SOLD', 'SOLD', 'AVAILABLE']);
    const event = bodyOf<EventSummaryBody>(
      await http().get(`/events/${eventId}`),
    );
    expect(event.availableSeats).toBe(1);
  });

  it('rejects a seat that was already sold (sequential requests)', async () => {
    const body = { seatIds: [seats[0].id] };
    await http().post('/orders').set(as('rival')).send(body).expect(409);
  });

  it('validates the body and the seats', async () => {
    const order = (seatIds: string[]) =>
      http().post('/orders').set(as('rival')).send({ seatIds });
    await order([]).expect(400);
    await order([seats[2].id, seats[2].id]).expect(400);
    await order(['00000000-0000-0000-0000-000000000000']).expect(404);
    const draftSeat = await ctx.prisma.seat.findFirstOrThrow({
      where: { eventId: draftId },
    });
    await order([draftSeat.id]).expect(409);
  });

  it('serves the OpenAPI spec', async () => {
    const res = await http().get('/docs-json').expect(200);
    expect(Object.keys(bodyOf<{ paths: object }>(res).paths)).toContain(
      '/orders',
    );
  });
});
