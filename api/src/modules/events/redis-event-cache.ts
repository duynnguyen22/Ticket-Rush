import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppConfigService } from '../../config/app-config.service';
import { REDIS_CLIENT } from '../../redis/redis.constants';
import { EventCache, LoadEvent } from './event-cache';
import { EventSummary } from './events.types';

const summary = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  venueName: z.string(),
  venueCity: z.string(),
  availableSeats: z.number().int().nonnegative(),
});

// A concurrent post-commit DEL revokes the right to fill from an old DB snapshot.
const FILL = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
  end
`;

function key(id: string): string {
  return 'event:summary:' + id.toLowerCase();
}

@Injectable()
export class RedisEventCache implements EventCache {
  private readonly logger = new Logger(RedisEventCache.name);
  private readonly pending = new Map<string, Promise<EventSummary>>();

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly config: AppConfigService,
  ) {}

  async remember(id: string, load: LoadEvent): Promise<EventSummary> {
    if (!this.config.cacheEnabled) return load();
    const name = key(id);
    const running = this.pending.get(name);
    if (running) return running;
    const request = this.read(name, load);
    this.pending.set(name, request);
    try {
      return await request;
    } finally {
      if (this.pending.get(name) === request) this.pending.delete(name);
    }
  }

  async invalidate(id: string): Promise<void> {
    const name = key(id);
    this.pending.delete(name);
    try {
      await this.redis.del(name);
    } catch {
      this.logger.warn('Event invalidation failed, relying on TTL');
    }
  }

  private async read(name: string, load: LoadEvent): Promise<EventSummary> {
    const token = 'loading:' + randomUUID();
    try {
      const hit = await this.redis.set(name, token, 'PX', 5000, 'NX', 'GET');
      if (hit?.startsWith('loading:')) return load();
      if (hit !== null) return summary.parse(JSON.parse(hit));
    } catch {
      this.logger.warn('Event cache unavailable, reading from Postgres');
      return load();
    }
    const event = await load();
    try {
      await this.redis.eval(
        FILL,
        1,
        name,
        token,
        JSON.stringify(event),
        this.config.cacheTtlSeconds,
      );
    } catch {
      this.logger.warn('Event cache fill failed');
    }
    return event;
  }
}
