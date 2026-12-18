import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AuthUser } from '../../common/auth/auth-user';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../generated/prisma/enums';
import { PaymentResponseDto, PaymentWebhookDto } from './dto/payment.dto';
import { TicketResponseDto } from './dto/ticket-response.dto';
import { PaymentsService } from './payments.service';
import { TicketsService } from './tickets.service';

@ApiTags('payments')
@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly tickets: TicketsService,
  ) {}

  @Roles(UserRole.BUYER)
  @Post('orders/:id/payments')
  create(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PaymentResponseDto> {
    return this.payments.create(id, buyer.id);
  }

  @Roles(UserRole.ADMIN)
  @Get('payments/review')
  review() {
    return this.payments.review();
  }

  @Public()
  @SkipThrottle({ ip: true, user: true })
  @Post('payments/webhook')
  @HttpCode(200)
  @ApiHeader({
    name: 'X-Signature',
    description: 'Hex HMAC-SHA256 over the original JSON bytes',
  })
  webhook(
    @Body() event: PaymentWebhookDto,
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-signature') signature?: string,
  ): Promise<void> {
    if (!request.rawBody)
      throw new UnauthorizedException('Missing signed body');
    return this.payments.receive(event, request.rawBody, signature);
  }

  @Roles(UserRole.BUYER)
  @Get('orders/:id/ticket')
  ticket(
    @CurrentUser() buyer: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TicketResponseDto> {
    return this.tickets.get(id, buyer.id);
  }
}
