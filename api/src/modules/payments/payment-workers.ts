import { Injectable } from '@nestjs/common';
import { ConfirmationConsumer } from './confirmation.consumer';
import { MockPaymentProvider } from './mock-payment.provider';
import { TicketsService } from './tickets.service';

@Injectable()
export class PaymentWorkers {
  constructor(
    private readonly mock: MockPaymentProvider,
    private readonly confirmation: ConfirmationConsumer,
    private readonly tickets: TicketsService,
  ) {}

  handlers() {
    return {
      'mock-webhook': (id: string) => this.mock.deliver(id),
      'payment-confirmation': (id: string) => this.confirmation.process(id),
      email: (id: string) => this.tickets.send(id),
    };
  }
}
