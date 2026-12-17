import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { IdempotencyRepository, StoredRequest } from './idempotency.repository';

/** Keys are remembered this long; a retry after that is a new request. */
export const IDEMPOTENCY_TTL_MS = 24 * 3600 * 1000;

export interface IdempotentRequest {
  userId: string;
  key: string;
  requestHash: string;
}

export type Outcome =
  | { kind: 'run'; reservationId: string }
  | { kind: 'replay'; statusCode: number; body: unknown };

/**
 * Begin → run the handler → complete (or abandon on failure).
 * The row is inserted *before* the handler runs, so parallel retries with the
 * same key can't all create an order: one wins the unique index, the others
 * get a 409 while it is in flight and the stored response afterwards.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly keys: IdempotencyRepository) {}

  async begin(request: IdempotentRequest): Promise<Outcome> {
    const reservation = await this.keys.reserve({
      ...request,
      expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
    });
    if (reservation.created) {
      return { kind: 'run', reservationId: reservation.id };
    }
    return replayOrReject(reservation.existing, request.requestHash);
  }

  complete(reservationId: string, statusCode: number, body: unknown) {
    return this.keys.complete(reservationId, statusCode, body);
  }

  abandon(reservationId: string): Promise<void> {
    return this.keys.abandon(reservationId);
  }
}

function replayOrReject(stored: StoredRequest, requestHash: string): Outcome {
  if (stored.requestHash !== requestHash) {
    throw new UnprocessableEntityException(
      'This Idempotency-Key was already used with a different request',
    );
  }
  if (stored.statusCode === null) {
    throw new ConflictException(
      'A request with this Idempotency-Key is still in progress',
    );
  }
  return {
    kind: 'replay',
    statusCode: stored.statusCode,
    body: stored.responseBody,
  };
}
