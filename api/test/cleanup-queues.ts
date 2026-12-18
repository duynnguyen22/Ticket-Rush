import { Redis } from 'ioredis';

// Only delete keys owned by this Jest process, after its test apps have closed.
afterAll(async () => {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  let cursor = '0';
  try {
    do {
      const [next, keys] = await redis.scan(
        cursor,
        'MATCH',
        `bull-test-${process.pid}:*`,
        'COUNT',
        500,
      );
      if (keys.length) await redis.unlink(...keys);
      cursor = next;
    } while (cursor !== '0');
  } finally {
    await redis.quit();
  }
});
