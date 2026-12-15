import request from 'supertest';
import {
  bodyOf,
  createTestApp,
  ErrorBody,
  refreshCookie,
  resetDatabase,
  TestContext,
} from './helpers';

interface AuthBody {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user: { id: string; email: string; role: string };
}

const NEW_USER = { email: 'Lan@TicketRush.test', password: 'super-secret-1' };

describe('Auth (e2e)', () => {
  let ctx: TestContext;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
    await resetDatabase(ctx.prisma);
  });

  afterAll(() => ctx.app.close());

  describe('register', () => {
    it('creates a BUYER, lowercases the email, never returns the hash', async () => {
      const res = await http()
        .post('/auth/register')
        .send(NEW_USER)
        .expect(201);
      expect(res.body).toMatchObject({
        email: 'lan@ticketrush.test',
        role: 'BUYER',
      });
      expect(res.body).not.toHaveProperty('passwordHash');
    });

    it('returns 409 in the standard error format for a duplicate email', async () => {
      const res = await http()
        .post('/auth/register')
        .send(NEW_USER)
        .expect(409);
      expect(bodyOf<ErrorBody>(res)).toMatchObject({
        statusCode: 409,
        error: 'Conflict',
        path: '/auth/register',
      });
    });

    it('rejects a self-assigned role (unknown fields are forbidden)', async () => {
      const res = await http()
        .post('/auth/register')
        .send({
          email: 'x@ticketrush.test',
          password: 'super-secret-1',
          role: 'ADMIN',
        })
        .expect(400);
      expect(bodyOf<ErrorBody>(res).details).toContain(
        'property role should not exist',
      );
    });

    it('returns 400 with details for an invalid body', async () => {
      const res = await http()
        .post('/auth/register')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);
      const body = bodyOf<ErrorBody>(res);
      expect(body.message).toBe('Validation failed');
      expect(body.details?.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('login and tokens', () => {
    it('returns 401 for a wrong password', async () => {
      await http()
        .post('/auth/login')
        .send({ ...NEW_USER, password: 'wrong-password' })
        .expect(401);
    });

    it('returns an access token and sets an httpOnly refresh cookie', async () => {
      const res = await http().post('/auth/login').send(NEW_USER).expect(200);
      const body = bodyOf<AuthBody>(res);
      expect(body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect(body).not.toHaveProperty('refreshToken');

      const cookie = res.get('Set-Cookie')?.[0] ?? '';
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Path=\/auth/);
      expect(cookie).toMatch(/SameSite=Strict/);
    });

    it('protects routes: 401 without a token or with a bad one, 200 with a good one', async () => {
      const login = await http().post('/auth/login').send(NEW_USER);
      const token = bodyOf<AuthBody>(login).accessToken;

      await http().get('/users/me').expect(401);
      await http()
        .get('/users/me')
        .auth('garbage', { type: 'bearer' })
        .expect(401);
      const me = await http()
        .get('/users/me')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(me.body).toMatchObject({ email: 'lan@ticketrush.test' });
    });
  });

  describe('refresh rotation', () => {
    it('rotates the cookie, and reusing an old one kills the whole family', async () => {
      const login = await http().post('/auth/login').send(NEW_USER);
      const first = refreshCookie(login);

      const rotated = await http()
        .post('/auth/refresh')
        .set('Cookie', first)
        .expect(200);
      const second = refreshCookie(rotated);
      expect(second).not.toBe(first);

      await http().post('/auth/refresh').set('Cookie', first).expect(401);
      await http().post('/auth/refresh').set('Cookie', second).expect(401);
    });

    it('returns 401 without a cookie', async () => {
      await http().post('/auth/refresh').expect(401);
    });

    it('logout returns 204 and the cookie no longer refreshes', async () => {
      const login = await http().post('/auth/login').send(NEW_USER);
      const cookie = refreshCookie(login);

      await http().post('/auth/logout').set('Cookie', cookie).expect(204);
      await http().post('/auth/refresh').set('Cookie', cookie).expect(401);
    });
  });
});
