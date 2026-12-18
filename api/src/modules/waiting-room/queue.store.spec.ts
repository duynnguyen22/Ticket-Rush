import { Test } from '@nestjs/testing';
import { AppConfigService } from '../../config/app-config.service';
import { REDIS_CLIENT } from '../../redis/redis.constants';
import { QueueStore } from './queue.store';

describe('QueueStore', () => {
  const evaluate = jest.fn();
  let store: QueueStore;

  beforeEach(async () => {
    evaluate.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        QueueStore,
        { provide: REDIS_CLIENT, useValue: { eval: evaluate } },
        { provide: AppConfigService, useValue: { nodeEnv: 'test' } },
      ],
    }).compile();
    store = module.get(QueueStore);
  });

  it('repeats the same join after a lost reply', async () => {
    evaluate
      .mockRejectedValueOnce(new Error('Command timed out'))
      .mockResolvedValueOnce([3, 0]);
    expect(await store.status('event', 'buyer', 'join')).toEqual({
      position: 3,
      expiry: 0,
    });
    expect(evaluate).toHaveBeenCalledTimes(2);
    expect(evaluate.mock.calls[1]).toEqual(evaluate.mock.calls[0]);
  });

  it.each([
    ['Command timed out', 2],
    ['Connection is closed', 1],
  ] as const)(
    'propagates %s after %i attempt(s)',
    async (message, attempts) => {
      evaluate.mockRejectedValue(new Error(message));
      await expect(store.status('event', 'buyer', 'poll')).rejects.toThrow(
        message,
      );
      expect(evaluate).toHaveBeenCalledTimes(attempts);
    },
  );
});
