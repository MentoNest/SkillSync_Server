import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ErrorCode, STATUS_ERROR_CODES } from '../exceptions/app.exceptions';
import { FieldErrors } from './validation-errors';

export interface ErrorResponseBody {
  success: false;
  statusCode: number;
  message: string;
  error: string;
  code: string;
  timestamp: string;
  path: string;
  requestId: string | null;
  errors?: FieldErrors[];
  stack?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();

    const body = this.buildBody(exception, request);

    if (body.statusCode >= 500) {
      this.logger.error(
        `${request.method} ${request.url} -> ${body.statusCode}`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    response.status(body.statusCode).json(body);
  }

  buildBody(exception: unknown, request: Request): ErrorResponseBody {
    const isProduction = process.env.NODE_ENV === 'production';
    const requestId = request.headers?.['x-request-id'];
    const base = {
      timestamp: new Date().toISOString(),
      path: request.url,
      requestId: typeof requestId === 'string' ? requestId : null,
    };

    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const raw = exception.getResponse();
      const payload =
        typeof raw === 'string'
          ? { message: raw }
          : (raw as Record<string, unknown>);
      const message = Array.isArray(payload.message)
        ? payload.message.join('; ')
        : String(payload.message ?? exception.message);

      return {
        success: false,
        statusCode,
        message,
        error:
          typeof payload.error === 'string'
            ? payload.error
            : (HttpStatus[statusCode] ?? 'Error'),
        code:
          typeof payload.code === 'string'
            ? payload.code
            : (STATUS_ERROR_CODES[statusCode] ?? ErrorCode.BadRequest),
        ...base,
        ...(Array.isArray(payload.errors)
          ? { errors: payload.errors as FieldErrors[] }
          : {}),
        ...(!isProduction && exception.stack ? { stack: exception.stack } : {}),
      };
    }

    // Unknown errors: never leak internals outside non-production.
    const stack = exception instanceof Error ? exception.stack : undefined;
    return {
      success: false,
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
      error: 'Internal Server Error',
      code: ErrorCode.Internal,
      ...base,
      ...(!isProduction && stack ? { stack } : {}),
    };
  }
}
