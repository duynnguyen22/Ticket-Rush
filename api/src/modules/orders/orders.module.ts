import { Module } from '@nestjs/common';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { OutboxModule } from '../outbox/outbox.module';
import { WaitingRoomModule } from '../waiting-room/waiting-room.module';
import { seatClaimProvider } from './claims/seat-claim.provider';
import { HoldExpiryService } from './hold-expiry.service';
import { OrderLifecycleRepository } from './order-lifecycle.repository';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';

@Module({
  imports: [IdempotencyModule, OutboxModule, WaitingRoomModule],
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
