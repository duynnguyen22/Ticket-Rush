import { Test } from '@nestjs/testing';
import { AppConfigService } from '../../config/app-config.service';
import { ConfirmationConsumer } from './confirmation.consumer';
import { ConfirmationRepository } from './confirmation.repository';
import { PaymentQueues } from './payment-queues';

describe('ConfirmationConsumer', () => {
  const confirm = jest.fn();
  const enqueue = jest.fn();
  let consumer: ConfirmationConsumer;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        ConfirmationConsumer,
        { provide: ConfirmationRepository, useValue: { confirm } },
        { provide: PaymentQueues, useValue: { enqueue } },
        { provide: AppConfigService, useValue: { paymentJobDelayMs: 0 } },
      ],
    }).compile();
    consumer = module.get(ConfirmationConsumer);
  });

  it('repairs the commit-to-email gap with the same job ID on replay', async () => {
    confirm
      .mockResolvedValueOnce({
        orderId: 'o',
        needsReview: false,
        replay: false,
      })
      .mockResolvedValueOnce({
        orderId: 'o',
        needsReview: false,
        replay: true,
      });
    enqueue.mockRejectedValueOnce(new Error('Redis offline'));
    await expect(consumer.process('p')).rejects.toThrow('Redis offline');
    await consumer.process('p');
    expect(confirm).toHaveBeenCalledWith('p');
    expect(enqueue.mock.calls).toEqual([
      ['email', 'o'],
      ['email', 'o'],
    ]);
  });

  it('does not issue a ticket for a late capture', async () => {
    confirm.mockResolvedValue({
      orderId: 'o',
      needsReview: true,
      replay: false,
    });
    await consumer.process('p');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('propagates database errors for BullMQ to retry', async () => {
    confirm.mockRejectedValue(new Error('transaction aborted'));
    await expect(consumer.process('p')).rejects.toThrow('transaction aborted');
    expect(enqueue).not.toHaveBeenCalled();
  });
});
