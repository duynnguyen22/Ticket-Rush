import { UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import { AppConfigService } from '../../config/app-config.service';
import { MockPaymentProvider } from './mock-payment.provider';
import { PAYMENT_QUEUES } from './payment-queues';

describe('MockPaymentProvider', () => {
  const secret = 'test'.repeat(12);
  const body = Buffer.from('{ "eventId": "capture" }');
  const signature = createHmac('sha256', secret).update(body).digest('hex');
  let provider: MockPaymentProvider;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        MockPaymentProvider,
        { provide: PAYMENT_QUEUES, useValue: {} },
        {
          provide: AppConfigService,
          useValue: { paymentWebhookSecret: secret },
        },
      ],
    }).compile();
    provider = module.get(MockPaymentProvider);
  });

  it('authenticates the exact bytes including whitespace', () => {
    expect(() => provider.verify(body, signature)).not.toThrow();
    const compact = Buffer.from('{"eventId":"capture"}');
    expect(() => provider.verify(compact, signature)).toThrow(
      UnauthorizedException,
    );
  });

  it.each([undefined, '', 'bad', '0'.repeat(64), signature + 'zz'])(
    'rejects %s',
    (invalid) => {
      expect(() => provider.verify(body, invalid)).toThrow(
        UnauthorizedException,
      );
    },
  );
});
