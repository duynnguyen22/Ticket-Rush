import { Inject, Injectable, Logger, Module } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constants';

// One fixed window. A blocked attempt never extends the deadline.
const INCREMENT = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  return {count, redis.call('PTTL', KEYS[1])}
`;

@Injectable()
export class RedisThrottleStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottleStorage.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async increment(key: string, ttl: number, limit: number) {
    try {
      const [totalHits, remaining] = (await this.redis.eval(
        INCREMENT,
        1,
        key,
        ttl,
      )) as [number, number];
      const timeToExpire = Math.ceil(remaining / 1000);
      const isBlocked = totalHits > limit;
      return {
        totalHits,
        timeToExpire,
        isBlocked,
        timeToBlockExpire: isBlocked ? timeToExpire : 0,
      };
    } catch {
      this.logger.warn(
        'Redis unavailable, allowing request without rate limit',
      );
      return {
        totalHits: 0,
        timeToExpire: 0,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }
}

@Module({ providers: [RedisThrottleStorage], exports: [RedisThrottleStorage] })
export class ThrottleStorageModule {}
