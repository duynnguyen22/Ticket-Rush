import {
  BadRequestException,
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Response } from 'express';
import { catchError, from, mergeMap, Observable, of, throwError } from 'rxjs';
import { AuthenticatedRequest } from '../../common/auth/auth-user';
import { IdempotencyService } from './idempotency.service';
import { hashRequest } from './request-hash';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const MAX_KEY_LENGTH = 255;

/**
 * Apply with @UseInterceptors on a mutating route. Without the header the
 * request runs as usual. With it, the response is stored per (user, key) and
 * replayed on retries, so a double-click or a retried timeout never does the
 * work twice. Requires JwtAuthGuard to have set `request.user`.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly idempotency: IdempotencyService,
    private readonly reflector: Reflector,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const key = readKey(request);
    if (!key || !request.user) return next.handle();

    const outcome = await this.idempotency.begin({
      userId: request.user.id,
      key,
      requestHash: hashRequest(request.method, request.path, request.body),
    });
    if (outcome.kind === 'replay') {
      http.getResponse<Response>().setHeader('Idempotent-Replayed', 'true');
      return of(outcome.body);
    }
    const statusCode = this.successStatus(context);
    const { reservationId } = outcome;
    return next.handle().pipe(
      mergeMap((body: unknown) =>
        from(this.idempotency.complete(reservationId, statusCode, body)).pipe(
          mergeMap(() => of(body)),
        ),
      ),
      catchError((error: unknown) =>
        from(this.idempotency.abandon(reservationId)).pipe(
          mergeMap(() => throwError(() => error)),
        ),
      ),
    );
  }

  private successStatus(context: ExecutionContext): number {
    const declared = this.reflector.get<number | undefined>(
      HTTP_CODE_METADATA,
      context.getHandler(),
    );
    const method = context.switchToHttp().getRequest<Request>().method;
    return declared ?? (method === 'POST' ? HttpStatus.CREATED : HttpStatus.OK);
  }
}

function readKey(request: AuthenticatedRequest): string | undefined {
  const raw = request.header(IDEMPOTENCY_HEADER);
  if (raw === undefined) return undefined;
  const key = raw.trim();
  if (key.length === 0 || key.length > MAX_KEY_LENGTH) {
    throw new BadRequestException(
      `${IDEMPOTENCY_HEADER} must be 1 to ${MAX_KEY_LENGTH} characters`,
    );
  }
  return key;
}
