import { ExecutionContext, Injectable, Module } from '@nestjs/common';
import {
  ThrottlerGuard,
  ThrottlerModule,
  ThrottlerModuleOptions,
} from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { AuthenticatedRequest } from '../common/auth/auth-user';
import { AppConfigService } from '../config/app-config.service';
import {
  RedisThrottleStorage,
  ThrottleStorageModule,
} from './redis-throttle.storage';

function requestOf(context: ExecutionContext): AuthenticatedRequest {
  return context.switchToHttp().getRequest<AuthenticatedRequest>();
}

function queuePoll(context: ExecutionContext): boolean {
  const { method, path } = requestOf(context);
  return method === 'GET' && /^\/events\/[^/]+\/queue\/?$/i.test(path);
}

function strictRoute(context: ExecutionContext): boolean {
  const { method, path } = requestOf(context);
  return (
    queuePoll(context) ||
    (method === 'POST' &&
      /^\/(auth\/login|orders(?:\/[^/]+\/payments)?|events\/[^/]+\/queue)\/?$/i.test(
        path,
      ))
  );
}

function identity(context: ExecutionContext): string {
  const req = requestOf(context);
  const { user, ip } = req;
  if (user) return user.id;
  const body: unknown = req.body;
  const email =
    body && typeof body === 'object' && 'email' in body
      ? body.email
      : undefined;
  return typeof email === 'string'
    ? ip + ':' + email.trim().toLowerCase()
    : String(ip);
}

function options(
  config: AppConfigService,
  storage: RedisThrottleStorage,
): ThrottlerModuleOptions {
  const ttl = config.throttleTtlSeconds * 1000;
  const prefix = 'throttle:' + config.nodeEnv + ':';
  return {
    storage,
    throttlers: [
      {
        name: 'ip',
        ttl,
        limit: config.throttleIpLimit,
        skipIf: () => !config.throttleEnabled,
        generateKey: (_, ip) => prefix + 'ip:' + ip,
      },
      {
        name: 'user',
        ttl,
        limit: (ctx) =>
          queuePoll(ctx) ? config.throttleTtlSeconds : config.throttleUserLimit,
        skipIf: (ctx) => !config.throttleEnabled || !strictRoute(ctx),
        getTracker: (_, ctx) => identity(ctx),
        generateKey: (ctx, id) =>
          prefix +
          ctx.getClass().name +
          ':' +
          ctx.getHandler().name +
          ':' +
          createHash('sha256').update(id).digest('hex'),
      },
    ],
  };
}

// Register on opposite sides of JWT authentication so invalid tokens also cost IP quota.
@Injectable()
export class IpThrottleGuard extends ThrottlerGuard {
  override async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = this.throttlers.filter((t) => t.name === 'ip');
  }
}

@Injectable()
export class UserThrottleGuard extends ThrottlerGuard {
  override async onModuleInit(): Promise<void> {
    await super.onModuleInit();
    this.throttlers = this.throttlers.filter((t) => t.name === 'user');
  }
}

@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      imports: [ThrottleStorageModule],
      inject: [AppConfigService, RedisThrottleStorage],
      useFactory: options,
    }),
  ],
})
export class ThrottleModule {}
