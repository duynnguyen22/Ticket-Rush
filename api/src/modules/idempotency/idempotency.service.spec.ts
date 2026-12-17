import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  IdempotencyRepository,
  NewReservation,
  Reservation,
  StoredRequest,
} from './idempotency.repository';
import { IdempotencyService } from './idempotency.service';

class FakeKeys {
  existing: StoredRequest | null = null;
  reserved: NewReservation[] = [];

  reserve(reservation: NewReservation): Promise<Reservation> {
    this.reserved.push(reservation);
    return Promise.resolve(
      this.existing
        ? { created: false, existing: this.existing }
        : { created: true, id: 'res-1' },
    );
  }
}

const request = { userId: 'u1', key: 'k1', requestHash: 'h1' };

describe('IdempotencyService.begin', () => {
  let keys: FakeKeys;
  let service: IdempotencyService;

  beforeEach(() => {
    keys = new FakeKeys();
    service = new IdempotencyService(keys as unknown as IdempotencyRepository);
  });

  it('reserves a new key with a 24 h expiry and lets the handler run', async () => {
    const outcome = await service.begin(request);
    expect(outcome).toEqual({ kind: 'run', reservationId: 'res-1' });
    const ttlMs = keys.reserved[0].expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(23.9 * 3600_000);
  });

  it('replays a completed request with the same hash', async () => {
    keys.existing = {
      id: 'res-0',
      requestHash: 'h1',
      statusCode: 201,
      responseBody: { id: 'order-1' },
    };
    await expect(service.begin(request)).resolves.toEqual({
      kind: 'replay',
      statusCode: 201,
      body: { id: 'order-1' },
    });
  });

  it('rejects the same key with a different request (422)', async () => {
    keys.existing = {
      id: 'res-0',
      requestHash: 'other',
      statusCode: 201,
      responseBody: {},
    };
    await expect(service.begin(request)).rejects.toThrow(
      UnprocessableEntityException,
    );
  });

  it('rejects a key whose first request is still in flight (409)', async () => {
    keys.existing = {
      id: 'res-0',
      requestHash: 'h1',
      statusCode: null,
      responseBody: null,
    };
    await expect(service.begin(request)).rejects.toThrow(ConflictException);
  });
});
