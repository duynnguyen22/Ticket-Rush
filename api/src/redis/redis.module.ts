import {
  Global,
  Inject,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import Redis from 'ioredis';
import { AppConfigService } from '../config/app-config.service';
import { DEAD_LETTERS, DeadLetters } from './job-recovery';
import { REDIS_CLIENT } from './redis.constants';

async function connectRedis(config: AppConfigService): Promise<Redis> {
  const logger = new Logger('Redis');
  const client = new Redis(config.redisUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 500,
    // Allow one polling interval during a sale. Keep cache-only fallback fast.
    commandTimeout: config.waitingRoomEnabled ? 2000 : 500,
    maxRetriesPerRequest: 1,
  });
  client.on('error', (error) => logger.warn(error.message));
  try {
    await client.connect();
  } catch {
    logger.warn('Redis unavailable at startup, reconnecting in background');
  }
  return client;
}

@Global()
@Module({
  providers: [
    { provide: DEAD_LETTERS, useClass: DeadLetters },
    {
      provide: REDIS_CLIENT,
      inject: [AppConfigService],
      useFactory: connectRedis,
    },
  ],
  exports: [REDIS_CLIENT, DEAD_LETTERS],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis) {}

  async onApplicationShutdown(): Promise<void> {
    try {
      if (this.client.status === 'ready') await this.client.quit();
    } catch {
      Logger.warn('Redis quit failed, closing socket', RedisModule.name);
    } finally {
      this.client.disconnect();
    }
  }
}
