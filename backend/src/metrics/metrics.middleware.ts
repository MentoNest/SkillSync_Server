import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MetricsService } from './metrics.service';

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(private readonly metrics: MetricsService) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const startedAt = process.hrtime.bigint();
    this.metrics.startRequest(request.method);
    let recorded = false;

    const record = () => {
      if (recorded) return;
      recorded = true;
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const matchedRoute = (
        request as Request & { route?: { path?: string } }
      ).route?.path;
      this.metrics.observeRequest(
        request.method,
        matchedRoute ?? 'unmatched',
        response.statusCode,
        elapsedMs,
      );
    };

    response.once('finish', record);
    response.once('close', record);
    next();
  }
}
