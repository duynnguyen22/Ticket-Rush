import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { HealthService } from './health.service';

function serviceWithPing(ping: () => Promise<void>): HealthService {
  const fakePrisma = { ping } as unknown as PrismaService;
  return new HealthService(fakePrisma);
}

describe('HealthService', () => {
  it('reports ok when the database answers', async () => {
    const service = serviceWithPing(() => Promise.resolve());

    await expect(service.check()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
  });

  it('throws 503 when the database is unreachable', async () => {
    const service = serviceWithPing(() =>
      Promise.reject(new Error('connection refused')),
    );

    await expect(service.check()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
