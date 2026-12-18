import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BuyStrategy, Env } from './env.schema';

/** Typed access to validated env vars. Inject this, never read process.env. */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<Env, true>) {}

  get nodeEnv(): Env['NODE_ENV'] {
    return this.config.get('NODE_ENV', { infer: true });
  }

  get port(): number {
    return this.config.get('PORT', { infer: true });
  }

  get databaseUrl(): string {
    return this.config.get('DATABASE_URL', { infer: true });
  }

  get redisUrl(): string {
    return this.config.get('REDIS_URL', { infer: true });
  }

  get cacheEnabled(): boolean {
    return this.config.get('CACHE_ENABLED', { infer: true });
  }

  get cacheTtlSeconds(): number {
    return this.config.get('CACHE_TTL_SECONDS', { infer: true });
  }

  get throttleEnabled(): boolean {
    return this.config.get('THROTTLE_ENABLED', { infer: true });
  }

  get throttleTtlSeconds(): number {
    return this.config.get('THROTTLE_TTL_SECONDS', { infer: true });
  }

  get throttleIpLimit(): number {
    return this.config.get('THROTTLE_IP_LIMIT', { infer: true });
  }

  get throttleUserLimit(): number {
    return this.config.get('THROTTLE_USER_LIMIT', { infer: true });
  }

  get runWorkers(): boolean {
    return this.config.get('RUN_WORKERS', { infer: true });
  }

  get paymentWebhookSecret(): string {
    return this.config.get('PAYMENT_WEBHOOK_SECRET', { infer: true });
  }

  get ticketSigningSecret(): string {
    return this.config.get('TICKET_SIGNING_SECRET', { infer: true });
  }

  get mockPaymentDelayMs(): number {
    return this.config.get('MOCK_PAYMENT_DELAY_MS', { infer: true });
  }

  get paymentJobDelayMs(): number {
    return this.config.get('PAYMENT_JOB_DELAY_MS', { infer: true });
  }

  get waitingRoomEnabled(): boolean {
    return this.config.get('WAITING_ROOM_ENABLED', { infer: true });
  }

  get waitingRoomAdmitPerMinute(): number {
    return this.config.get('WAITING_ROOM_ADMIT_PER_MINUTE', { infer: true });
  }

  get waitingRoomTokenTtlSeconds(): number {
    return this.config.get('WAITING_ROOM_TOKEN_TTL_SECONDS', { infer: true });
  }

  get jwtAccessSecret(): string {
    return this.config.get('JWT_ACCESS_SECRET', { infer: true });
  }

  get jwtAccessTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  get refreshTokenTtlDays(): number {
    return this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
  }

  get cookieSecure(): boolean {
    return this.config.get('COOKIE_SECURE', { infer: true });
  }

  get buyStrategy(): BuyStrategy {
    return this.config.get('BUY_STRATEGY', { infer: true });
  }

  get holdTtlSeconds(): number {
    return this.config.get('HOLD_TTL_SECONDS', { infer: true });
  }
}
