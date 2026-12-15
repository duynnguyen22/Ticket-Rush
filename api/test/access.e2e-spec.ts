import request from 'supertest';
import { UserRole } from '../src/generated/prisma/enums';
import {
  bodyOf,
  createTestApp,
  createUser,
  loginAs,
  resetDatabase,
  TestContext,
} from './helpers';

interface EventBody {
  id: string;
  status: string;
  organizerId: string;
}

const day = 24 * 3600 * 1000;
const SEATS = [
  { section: 'A', rowLabel: '1', seatNumber: '1', price: 1500000 },
  { section: 'A', rowLabel: '1', seatNumber: '2', price: 1500000 },
];

describe('Roles and organizer flow (e2e)', () => {
  let ctx: TestContext;
  let venueId: string;
  let buyerId: string;
  const tokens: Record<'admin' | 'organizer' | 'rival' | 'buyer', string> = {
    admin: '',
    organizer: '',
    rival: '',
    buyer: '',
  };
  const http = () => request(ctx.app.getHttpServer());
  const as = (who: keyof typeof tokens) => ({
    Authorization: `Bearer ${tokens[who]}`,
  });
  const eventBody = () => ({
    venueId,
    title: 'E2E Night',
    startsAt: new Date(Date.now() + 30 * day).toISOString(),
    endsAt: new Date(Date.now() + 30 * day + 3 * 3600 * 1000).toISOString(),
  });

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.prisma);
    await createUser(ctx.prisma, 'admin@e2e.test', UserRole.ADMIN);
    await createUser(ctx.prisma, 'organizer@e2e.test', UserRole.ORGANIZER);
    await createUser(ctx.prisma, 'rival@e2e.test', UserRole.ORGANIZER);
    buyerId = await createUser(ctx.prisma, 'buyer@e2e.test', UserRole.BUYER);
    venueId = (
      await ctx.prisma.venue.create({
        data: { name: 'E2E Hall', address: '1 Test St', city: 'HCMC' },
      })
    ).id;
    for (const who of Object.keys(tokens) as (keyof typeof tokens)[]) {
      tokens[who] = await loginAs(ctx, `${who}@e2e.test`);
    }
  });

  afterAll(() => ctx.app.close());

  it('401 when anonymous, 403 for a buyer', async () => {
    await http().post('/events').send(eventBody()).expect(401);
    await http().post('/events').set(as('buyer')).send(eventBody()).expect(403);
  });

  it('runs the organizer flow: draft -> seats -> publish, with every rule enforced', async () => {
    const created = await http()
      .post('/events')
      .set(as('organizer'))
      .send(eventBody())
      .expect(201);
    const event = bodyOf<EventBody>(created);
    expect(event.status).toBe('DRAFT');
    const seatsUrl = `/events/${event.id}/seats`;

    await http()
      .post(`/events/${event.id}/publish`)
      .set(as('organizer'))
      .expect(409);
    await http()
      .post(seatsUrl)
      .set(as('rival'))
      .send({ seats: SEATS })
      .expect(403);
    await http()
      .post(seatsUrl)
      .set(as('organizer'))
      .send({ seats: SEATS })
      .expect(201);
    await http()
      .post(seatsUrl)
      .set(as('organizer'))
      .send({ seats: SEATS })
      .expect(409);

    await http()
      .patch(`/events/${event.id}`)
      .set(as('rival'))
      .send({ title: 'Hijacked' })
      .expect(403);
    await http()
      .patch(`/events/${event.id}`)
      .set(as('admin'))
      .send({ title: 'Renamed by admin' })
      .expect(200);

    const published = await http()
      .post(`/events/${event.id}/publish`)
      .set(as('organizer'))
      .expect(200);
    expect(bodyOf<EventBody>(published).status).toBe('PUBLISHED');
    await http()
      .post(`/events/${event.id}/publish`)
      .set(as('organizer'))
      .expect(409);
    await http()
      .post(seatsUrl)
      .set(as('organizer'))
      .send({ seats: SEATS })
      .expect(409);
  });

  it('rejects an event that ends before it starts', async () => {
    const body = {
      ...eventBody(),
      endsAt: new Date(Date.now() + day).toISOString(),
    };
    await http().post('/events').set(as('organizer')).send(body).expect(400);
  });

  it('only an admin can change roles; the new role applies from the next login', async () => {
    const url = `/users/${buyerId}/role`;
    await http()
      .patch(url)
      .set(as('organizer'))
      .send({ role: 'ORGANIZER' })
      .expect(403);
    await http()
      .patch(url)
      .set(as('admin'))
      .send({ role: 'ORGANIZER' })
      .expect(200);

    // The old access token still says BUYER until it is refreshed or re-issued.
    await http().post('/events').set(as('buyer')).send(eventBody()).expect(403);
    tokens.buyer = await loginAs(ctx, 'buyer@e2e.test');
    await http().post('/events').set(as('buyer')).send(eventBody()).expect(201);
  });
});
