import { Provider } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import { BuyStrategy } from '../../../config/env.schema';
import { ConditionalUpdateClaim } from './conditional-update.claim';
import { ForUpdateClaim } from './for-update.claim';
import { NaiveClaim } from './naive.claim';
import { SEAT_CLAIM, SeatClaim } from './seat-claim';

/** Strategy map: BUY_STRATEGY picks the implementation (ADR-002). */
const CLAIMS: Record<BuyStrategy, () => SeatClaim> = {
  naive: () => new NaiveClaim(),
  pessimistic: () => new ForUpdateClaim(false),
  skip_locked: () => new ForUpdateClaim(true),
  optimistic: () => new ConditionalUpdateClaim(),
};

export const seatClaimProvider: Provider = {
  provide: SEAT_CLAIM,
  inject: [AppConfigService],
  useFactory: (config: AppConfigService): SeatClaim =>
    CLAIMS[config.buyStrategy](),
};
