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
};

export function mapPrismaError(exception: unknown): MappedError | undefined {
  if (!(exception instanceof Prisma.PrismaClientKnownRequestError)) {
    return undefined;
  }
  return PRISMA_CODES[exception.code];
}
