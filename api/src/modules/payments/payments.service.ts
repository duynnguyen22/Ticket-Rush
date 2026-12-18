import { Inject, Injectable } from '@nestjs/common';
import { PAYMENT_PROVIDER } from './payment-provider';
import type { PaymentProvider } from './payment-provider';
import { PAYMENT_QUEUES, type PaymentQueuePort } from './payment-queues';
import { PaymentsRepository } from './payments.repository';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly payments: PaymentsRepository,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    @Inject(PAYMENT_QUEUES) private readonly queues: PaymentQueuePort,
  ) {}

  review() {
    return this.payments.review();
  }

  async create(orderId: string, buyerId: string) {
    const payment = await this.payments.reserve(
      orderId,
      buyerId,
      this.provider.name,
    );
    if (payment.status === 'PENDING') await this.provider.create(payment.id);
    return { paymentId: payment.id, orderId, status: payment.status };
  }

  async receive(
    event: { paymentId: string; eventId: string; capturedAt?: string },
    raw: Buffer,
    signature?: string,
  ): Promise<void> {
    this.provider.verify(raw, signature);
    const pending = await this.payments.recordSuccess(
      event,
      this.provider.name,
    );
    if (pending)
      await this.queues.enqueue('payment-confirmation', event.paymentId);
  }
}
