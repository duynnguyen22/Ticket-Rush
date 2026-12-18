import { ApiHeader, ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/enums';
import {
  AdmissionGuard,
  ADMISSION_HEADER,
} from '../waiting-room/admission.guard';
import {
  IDEMPOTENCY_HEADER,
  IdempotencyInterceptor,
} from '../idempotency/idempotency.interceptor';
import { CreateOrderDto } from './dto/create-order.dto';
import { OrderResponseDto } from './dto/order-response.dto';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@Controller('orders')
@Roles(UserRole.BUYER)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  /** Holds the seats for 10 minutes as a PENDING order. */
  @Post()
  @UseGuards(AdmissionGuard)
  @ApiHeader({
    name: ADMISSION_HEADER,
    required: false,
    description: 'Required when the waiting room is enabled.',
  })
  @UseInterceptors(IdempotencyInterceptor)
  @ApiHeader({
    name: IDEMPOTENCY_HEADER,
    required: false,
    description:
      'Any unique string per attempt (e.g. a UUID). Retrying with the same key returns the stored response instead of creating a second order.',
  })
  async create(
    @CurrentUser() buyer: AuthUser,
    @Body() dto: CreateOrderDto,
  ): Promise<OrderResponseDto> {
    const order = await this.ordersService.placeOrder(buyer, dto.seatIds);
    return OrderResponseDto.from(order);
  }

  @Get(':id')
  async findOne(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponseDto> {
    return OrderResponseDto.from(await this.ordersService.getOrder(buyer, id));
  }

  /** PENDING -> PAID; the held seats become SOLD. (Real payments arrive in Week 8.) */
  @Post(':id/pay')
  @HttpCode(HttpStatus.OK)
  async pay(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponseDto> {
    return OrderResponseDto.from(await this.ordersService.pay(buyer, id));
  }

  /** PENDING -> CANCELLED; the held seats go back on sale. */
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<OrderResponseDto> {
    return OrderResponseDto.from(await this.ordersService.cancel(buyer, id));
  }
}
