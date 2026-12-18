import {
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';
import { PaymentStatus } from '../../../generated/prisma/enums';

export class PaymentResponseDto {
  paymentId!: string;
  orderId!: string;
  status!: PaymentStatus;
}

/** The mock provider emits only successful capture events. */
export class PaymentWebhookDto {
  @IsUUID()
  paymentId!: string;

  @IsString()
  @Length(1, 100)
  eventId!: string;

  @IsOptional()
  @IsDateString({ strict: true })
  capturedAt?: string;
}
