import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { map, Observable } from 'rxjs';
import { REQUEST_ID_HEADER } from '../middleware/request-id.middleware';
import {
  RESPONSE_MESSAGE_KEY,
  SKIP_ENVELOPE_KEY,
} from './response.decorators';
import { SuccessEnvelope } from './response.types';

const isPaginated = (value: unknown): value is { data: unknown[]; meta: object; links?: object } =>
  !!value &&
  typeof value === 'object' &&
  Array.isArray((value as { data?: unknown }).data) &&
  typeof (value as { meta?: unknown }).meta === 'object';

/** Wraps every successful response in `{ success, statusCode, message, data, timestamp, path, requestId }`. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_ENVELOPE_KEY, targets)) {
      return next.handle();
    }
    const message =
      this.reflector.getAllAndOverride<string | undefined>(RESPONSE_MESSAGE_KEY, targets) ??
      'OK';
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    return next.handle().pipe(
      map((payload): unknown => {
        if (payload instanceof StreamableFile) return payload;

        const requestId = request.headers[REQUEST_ID_HEADER];
        const envelope: SuccessEnvelope = {
          success: true,
          statusCode: response.statusCode,
          message,
          // Paginated results move into data as { items, meta, links? }.
          data: isPaginated(payload)
            ? {
                items: payload.data,
                meta: payload.meta,
                ...(payload.links && { links: payload.links }),
              }
            : (payload ?? null),
          timestamp: new Date().toISOString(),
          path: request.originalUrl ?? request.url,
          requestId: typeof requestId === 'string' ? requestId : null,
        };
        return envelope;
      }),
    );
  }
}
