import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request, { Response } from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupSwagger } from '../src/swagger';

export const PASSWORD = 'e2e-password-123';

export interface TestContext {
  app: INestApplication<App>;
  prisma: PrismaService;
}

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}

/** `overrides` swaps providers by token (e.g. a seat-claim strategy) before compiling. */
export async function createTestApp(
  overrides: Record<symbol, object> = {},
): Promise<TestContext> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  for (const token of Object.getOwnPropertySymbols(overrides)) {
    builder = builder.overrideProvider(token).useValue(overrides[token]);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    rawBody: true,
  });
  setupSwagger(app);
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE order_event_receipts, outbox_events, refresh_tokens, payments, order_items, orders, seats, events, venues, users CASCADE',
  );
}

/** Cost 4 keeps tests fast; bcrypt.compare works with any cost. */
export async function createUser(
  prisma: PrismaService,
  email: string,
  role: UserRole,
): Promise<string> {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const user = await prisma.user.create({
    data: { email, passwordHash, role },
  });
  return user.id;
}

export async function loginAs(
  ctx: TestContext,
  email: string,
): Promise<string> {
  const res = await request(ctx.app.getHttpServer())
    .post('/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  return bodyOf<{ accessToken: string }>(res).accessToken;
}

export function bodyOf<T>(res: Response): T {
  return res.body as T;
}

export function refreshCookie(res: Response): string {
  const cookies = res.get('Set-Cookie') ?? [];
  const cookie = cookies.find((c) => c.startsWith('refresh_token='));
  if (!cookie) throw new Error('No refresh_token cookie in response');
  return cookie.split(';')[0];
}
