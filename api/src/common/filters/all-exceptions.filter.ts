import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { mapPrismaError } from './prisma-error.mapper';

/** The one error shape every endpoint returns. */
export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: string[];
  path: string;
  timestamp: string;
}

interface Described {
  status: number;
  message: string;
  details?: string[];
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const { status, message, details } = describe(exception);
    if (status >= 500) this.logger.error(exception);

    const body: ErrorBody = {
      statusCode: status,
      error: STATUS_CODES[status] ?? 'Error',
      message,
      ...(details && { details }),
      path: request.url,
      timestamp: new Date().toISOString(),
    };
    http.getResponse<Response>().status(status).json(body);
  }
}

function describe(exception: unknown): Described {
  if (exception instanceof HttpException) return describeHttp(exception);
  const prisma = mapPrismaError(exception);
  if (prisma) return prisma;
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: 'Internal server error',
  };
}

/** ValidationPipe puts a string[] in `message`; surface it as `details`. */
function describeHttp(exception: HttpException): Described {
  const status = exception.getStatus();
  const response = exception.getResponse();
  const raw =
    typeof response === 'object' && 'message' in response
      ? response.message
      : response;
  if (Array.isArray(raw)) {
    return { status, message: 'Validation failed', details: raw.map(String) };
  }
  return { status, message: typeof raw === 'string' ? raw : exception.message };
}
