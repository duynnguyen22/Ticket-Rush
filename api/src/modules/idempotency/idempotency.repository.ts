import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface StoredRequest {
  id: string;
  requestHash: string;
  statusCode: number | null;
  responseBody: unknown;
}

export interface NewReservation {
  userId: string;
  key: string;
  requestHash: string;
  expiresAt: Date;
}

export type Reservation =
  { created: true; id: string } | { created: false; existing: StoredRequest };

const SELECT = {
  id: true,
  requestHash: true,
  statusCode: true,
  responseBody: true,
} as const;

/** The `idempotency_keys` table: one row per (user, key), unique index enforced. */
@Injectable()
export class IdempotencyRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Inserts the key, or returns the row that already owns it (the unique index decides). */
  async reserve(reservation: NewReservation): Promise<Reservation> {
    const { userId, key } = reservation;
    await this.prisma.idempotencyKey.deleteMany({
      where: { userId, key, expiresAt: { lte: new Date() } },
    });
    try {
      const row = await this.prisma.idempotencyKey.create({
        data: reservation,
        select: { id: true },
      });
      return { created: true, id: row.id };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing = await this.prisma.idempotencyKey.findUniqueOrThrow({
        where: { userId_key: { userId, key } },
        select: SELECT,
      });
      return { created: false, existing };
    }
  }

  async complete(id: string, statusCode: number, body: unknown): Promise<void> {
    await this.prisma.idempotencyKey.update({
      where: { id },
      data: { statusCode, responseBody: body as Prisma.InputJsonValue },
    });
  }

  /** The handler failed: free the key so the client can retry. */
  async abandon(id: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({ where: { id } });
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}
