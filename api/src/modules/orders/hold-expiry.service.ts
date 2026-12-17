import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { OrdersService } from './orders.service';

/** How often the release job looks for lapsed holds. */
export const HOLD_RELEASE_INTERVAL_MS = 10_000;

/**
 * Releases expired holds on a timer (Week 6). An in-process interval is enough
 * for one API instance; Phase 3 moves this to a BullMQ repeatable job so three
 * instances don't all run it. A hold that lapses while the server is down stays
 * HELD until the next tick after restart: the seat is blocked, never oversold,
 * because paying checks `expires_at` too.
 */
@Injectable()
export class HoldExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HoldExpiryService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly orders: OrdersService) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick(), HOLD_RELEASE_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    try {
      const expired = await this.orders.releaseExpiredHolds();
      if (expired > 0) this.logger.log(`Expired ${expired} unpaid order(s)`);
    } catch (error) {
      this.logger.error('Hold release failed', error);
    }
  }
}
