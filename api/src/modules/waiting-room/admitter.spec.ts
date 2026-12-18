import { Admitter } from './admitter';

describe('Admitter', () => {
  const config = {
    nodeEnv: 'test' as const,
    waitingRoomEnabled: true,
    waitingRoomAdmitPerMinute: 120,
    waitingRoomTokenTtlSeconds: 30,
  };

  it('applies the same budget independently to each active event', async () => {
    const store = {
      activeEvents: jest.fn().mockResolvedValue(['a', 'b']),
      admit: jest.fn().mockResolvedValue(2),
    };
    await new Admitter(store, config).tick();
    const limits = { perMinute: 120, ttlSeconds: 30 };
    expect(store.admit.mock.calls).toEqual([
      ['a', limits],
      ['b', limits],
    ]);
  });

  it('does no Redis work when disabled', async () => {
    const store = { activeEvents: jest.fn(), admit: jest.fn() };
    await new Admitter(store, { ...config, waitingRoomEnabled: false }).tick();
    expect(store.activeEvents).not.toHaveBeenCalled();
  });
});
