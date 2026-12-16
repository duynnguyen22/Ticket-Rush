import { Module } from '@nestjs/common';
import { seatClaimProvider } from './claims/seat-claim.provider';
import { OrdersController } from './orders.controller';
import { OrdersRepository } from './orders.repository';
import { OrdersService } from './orders.service';

@Module({
  controllers: [OrdersController],
  providers: [OrdersService, OrdersRepository, seatClaimProvider],
})
export class OrdersModule {}
