import { AdmissionTokens } from './admission-tokens';

describe('AdmissionTokens', () => {
  const tokens = new AdmissionTokens({ jwtAccessSecret: 'x'.repeat(32) });
  const expiry = Date.now() + 60000;
  const token = tokens.issue('buyer', 'event', expiry);

  it('authenticates the event for exactly one buyer', () => {
    expect(tokens.verifiedEvent(token, 'buyer')).toBe('event');
    expect(tokens.verifiedEvent(token, 'rival')).toBeNull();
    expect(
      tokens.verifiedEvent(token.replace('event', 'other'), 'buyer'),
    ).toBeNull();
    expect(tokens.verifiedEvent(token + 'x', 'buyer')).toBeNull();
    expect(
      tokens.verifiedEvent(
        token.replace(String(expiry), String(expiry + 1)),
        'buyer',
      ),
    ).toBeNull();
  });

  it('rejects expired tokens even when correctly signed', () => {
    const expired = tokens.issue('buyer', 'event', Date.now());
    expect(tokens.verifiedEvent(expired, 'buyer')).toBeNull();
    expect(tokens.verifiedEvent('invalid', 'buyer')).toBeNull();
  });
});
