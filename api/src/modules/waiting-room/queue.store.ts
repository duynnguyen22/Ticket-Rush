import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfigService } from '../../config/app-config.service';
import { REDIS_CLIENT } from '../../redis/redis.constants';

// Join, rank and grant lookup share one snapshot. A repeat join keeps the original score.
const STATUS = `
  local expiry = redis.call('GET', KEYS[1] .. ':grant:' .. ARGV[2])
  if expiry then return {0, tonumber(expiry)} end
  if ARGV[3] == 'join' then
    local t = redis.call('TIME')
    redis.call('ZADD', KEYS[1], 'NX', t[1] * 1000000 + t[2], ARGV[2])
    redis.call('SADD', KEYS[2], ARGV[1])
  end
  local rank = redis.call('ZRANK', KEYS[1], ARGV[2])
  return {rank and rank + 1 or 0, 0}
`;

// At most one batch per second across all replicas. Distribute the fractional
// remainder over 60 batches, including rates below 60/min. Never bank idle capacity.
const ADMIT = `
  local key = KEYS[1]
  if not redis.call('SET', key .. ':lock', 1, 'NX', 'PX', 1000) then return 0 end
  local slot = redis.call('INCR', key .. ':slot')
  redis.call('EXPIRE', key .. ':slot', 60)
  local rate = tonumber(ARGV[2])
  local n = math.ceil(slot * rate / 60) - math.ceil((slot - 1) * rate / 60)
  if n == 0 then return 0 end
  local buyers = redis.call('ZPOPMIN', key, n)
  local t = redis.call('TIME')
  local expiry = t[1] * 1000 + math.floor(t[2] / 1000) + ARGV[3] * 1000
  for i = 1, #buyers, 2 do
    redis.call('SET', key .. ':grant:' .. buyers[i], expiry, 'PXAT', expiry)
  end
  if redis.call('ZCARD', key) == 0 then redis.call('SREM', KEYS[2], ARGV[1]) end
  return #buyers / 2
`;

export interface AdmissionLimits {
  perMinute: number;
  ttlSeconds: number;
}

@Injectable()
export class QueueStore {
  private readonly prefix: string;

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    config: AppConfigService,
  ) {
    this.prefix = config.nodeEnv === 'test' ? 'test:waiting:' : 'waiting:';
  }

  async consume(
    eventId: string,
    buyerId: string,
    expiry: string,
  ): Promise<boolean> {
    const key = this.prefix + eventId + ':grant:' + buyerId;
    const removed = await this.redis.eval(
      `
      if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
      return redis.call('DEL', KEYS[1])
    `,
      1,
      key,
      expiry,
    );
    return removed === 1;
  }

  activeEvents(): Promise<string[]> {
    return this.redis.smembers(this.prefix + 'active');
  }

  async status(eventId: string, buyerId: string, action: 'join' | 'poll') {
    const lookup = () =>
      this.redis.eval(
        STATUS,
        2,
        this.prefix + eventId,
        this.prefix + 'active',
        eventId,
        buyerId,
        action,
      ) as Promise<[number, number]>;
    const [position, expiry] = await lookup().catch((error: unknown) => {
      // A timed-out join may already have run. ZADD NX preserves its rank.
      if (error instanceof Error && error.message === 'Command timed out')
        return lookup();
      throw error;
    });
    return { position, expiry };
  }

  admit(eventId: string, limits: AdmissionLimits): Promise<number> {
    return this.redis.eval(
      ADMIT,
      2,
      this.prefix + eventId,
      this.prefix + 'active',
      eventId,
      limits.perMinute,
      limits.ttlSeconds,
    ) as Promise<number>;
  }
}
