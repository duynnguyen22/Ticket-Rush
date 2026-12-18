import { Test } from '@nestjs/testing';
import { AppConfigService } from '../../config/app-config.service';
import { ConfirmationConsumer } from './confirmation.consumer';
import { ConfirmationRepository } from './confirmation.repository';
import { EVENT_CACHE } from '../events/event-cache';

describe('ConfirmationConsumer', () => {
  const confirm = jest.fn();
  const invalidate = jest.fn();
  let consumer: ConfirmationConsumer;

  beforeEach(async () => {
    jest.resetAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        ConfirmationConsumer,
        { provide: ConfirmationRepository, useValue: { confirm } },
        { provide: EVENT_CACHE, useValue: { invalidate } },
        { provide: AppConfigService, useValue: { paymentJobDelayMs: 0 } },
      ],
    }).compile();
    consumer = module.get(ConfirmationConsumer);
  });

  it('evicts a paid event after commit and on replay', async () => {
    confirm
      .mockResolvedValueOnce({
        orderId: 'o',
        eventId: 'event',
        needsReview: false,
        replay: false,
      })
      .mockResolvedValueOnce({
        orderId: 'o',
        eventId: 'event',
        needsReview: false,
        replay: true,
      });
    await consumer.process('p');
    await consumer.process('p');
    expect(confirm).toHaveBeenCalledWith('p');
    expect(invalidate.mock.calls).toEqual([['event'], ['event']]);
  });

  it('skips invalidation for a late capture', async () => {
    confirm.mockResolvedValue({
      orderId: 'o',
      eventId: 'event',
      needsReview: true,
      replay: false,
    });
    await consumer.process('p');
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('propagates database errors for BullMQ to retry', async () => {
    confirm.mockRejectedValue(new Error('transaction aborted'));
    await expect(consumer.process('p')).rejects.toThrow('transaction aborted');
    expect(invalidate).not.toHaveBeenCalled();
  });
});
