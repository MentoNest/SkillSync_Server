import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { REQUEST_ID_HEADER } from '../middleware/request-id.middleware';
import { ErrorEnvelope } from './response.types';

export function buildErrorEnvelope(exception: unknown, request: Request): ErrorEnvelope {
  const requestId = request.headers?.[REQUEST_ID_HEADER];
  const base = {
    success: false as const,
    timestamp: new Date().toISOString(),
    path: request.originalUrl ?? request.url,
    requestId: typeof requestId === 'string' ? requestId : null,
  };

  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    const raw = exception.getResponse();
    const payload = typeof raw === 'string' ? { message: raw } : (raw as Record<string, unknown>);
    return {
      ...base,
      statusCode,
      error: typeof payload.error === 'string' ? payload.error : (HttpStatus[statusCode] ?? 'Error'),
      message: Array.isArray(payload.message)
        ? payload.message.join('; ')
        : String(payload.message ?? exception.message),
      ...(Array.isArray(payload.errors) && {
        errors: payload.errors as ErrorEnvelope['errors'],
      }),
    };
  }
  return {
    ...base,
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    error: 'Internal Server Error',
    message: 'Internal server error',
  };
}

@Catch()
export class ErrorEnvelopeFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorEnvelopeFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const body = buildErrorEnvelope(exception, request);
    if (body.statusCode >= 500) {
      this.logger.error(
        `${request.method} ${request.url}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    http.getResponse<Response>().status(body.statusCode).json(body);
  }
}
