import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service';
import { PaymentProvider, WebhookSimulator } from './payment-provider';
import { PAYMENT_QUEUES, type PaymentQueuePort } from './payment-queues';

@Injectable()
export class MockPaymentProvider implements PaymentProvider, WebhookSimulator {
  readonly name = 'mock';

  constructor(
    private readonly config: AppConfigService,
    @Inject(PAYMENT_QUEUES) private readonly queues: PaymentQueuePort,
  ) {}

  create(paymentId: string): Promise<void> {
    return this.queues.enqueue(
      'mock-webhook',
      paymentId,
      this.config.mockPaymentDelayMs,
    );
  }

  async deliver(paymentId: string, capturedAt: string): Promise<void> {
    const body = JSON.stringify({
      paymentId,
      capturedAt,
      eventId: `mock-${paymentId}`,
    });
    const response = await fetch(
      `http://127.0.0.1:${this.config.port}/payments/webhook`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature': this.sign(Buffer.from(body)).toString('hex'),
        },
        body,
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok)
      throw new Error(`Webhook returned HTTP ${response.status}`);
  }

  verify(body: Buffer, signature?: string): void {
    if (
      !signature ||
      !/^[a-f\d]{64}$/i.test(signature) ||
      !timingSafeEqual(this.sign(body), Buffer.from(signature, 'hex'))
    ) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
  }

  private sign(body: Buffer): Buffer {
    return createHmac('sha256', this.config.paymentWebhookSecret)
      .update(body)
      .digest();
  }
}
