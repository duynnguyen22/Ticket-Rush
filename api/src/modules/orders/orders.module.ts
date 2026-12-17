import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { seatClaimProvider } from './claims/seat-claim.provider';
import { HoldExpiryService } from './hold-expiry.service';
import { OrderLifecycleRepository } from './order-lifecycle.repository';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';

@Module({
  imports: [IdempotencyModule],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    OrderLifecycleRepository,
    HoldExpiryService,
    seatClaimProvider,
  ],
})
export class OrdersModule {}
