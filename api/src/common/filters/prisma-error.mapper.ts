import { HttpStatus } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

export interface MappedError {
  status: HttpStatus;
  message: string;
}

/** DB constraints are the last line of defense; turn their errors into clean HTTP codes. */
const PRISMA_CODES: Record<string, MappedError> = {
  P2002: { status: HttpStatus.CONFLICT, message: 'Resource already exists' },
  P2003: {
    status: HttpStatus.BAD_REQUEST,
    message: 'Referenced resource does not exist',
  },
  P2025: { status: HttpStatus.NOT_FOUND, message: 'Resource not found' },
  // Serialization failure or deadlock: the transaction was rolled back; the client may retry.
  P2034: {
    status: HttpStatus.CONFLICT,
    message: 'Conflicting update, please retry',
  },
  // Could not get a DB connection within the transaction's maxWait: the pool is
  // saturated (seen once in 6,000 flash-sale requests, Week 5). Retryable.
  P2028: {
    status: HttpStatus.SERVICE_UNAVAILABLE,
    message: 'The system is busy, please retry',
  },
};

export function mapPrismaError(exception: unknown): MappedError | undefined {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) {
    return undefined;
  }
  return PRISMA_CODES[exception.code];
}
