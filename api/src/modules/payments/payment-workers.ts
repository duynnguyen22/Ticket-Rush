import { Inject, Injectable } from '@nestjs/common';
import { ConfirmationConsumer } from './confirmation.consumer';
import { WEBHOOK_SIMULATOR, type WebhookSimulator } from './payment-provider';
import { TicketsService } from './tickets.service';

@Injectable()
export class PaymentWorkers {
  constructor(
    @Inject(WEBHOOK_SIMULATOR) private readonly mock: WebhookSimulator,
    private readonly confirmation: ConfirmationConsumer,
    private readonly tickets: TicketsService,
  ) {}

  handlers() {
    return {
      'mock-webhook': (id: string, capturedAt: string) =>
        this.mock.deliver(id, capturedAt),
      'payment-confirmation': (id: string) => this.confirmation.process(id),
      email: (id: string) => this.tickets.send(id),
    };
  }
}
