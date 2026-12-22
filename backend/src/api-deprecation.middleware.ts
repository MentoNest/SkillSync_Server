import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const API_VERSION_PATH = /^\/api\/v([^/]+)(?:\/|$)/;

@Injectable()
export class ApiDeprecationMiddleware implements NestMiddleware {
  private readonly logger = new Logger(ApiDeprecationMiddleware.name);
  private readonly deprecatedVersions = new Set(
    (process.env.DEPRECATED_API_VERSIONS ?? '')
      .split(',')
      .map((version) => version.trim())
      .filter(Boolean),
  );

  use(request: Request, response: Response, next: NextFunction): void {
    const version = request.path.match(API_VERSION_PATH)?.[1];

    if (version && this.deprecatedVersions.has(version)) {
      response.setHeader('Deprecation', 'true');
      this.logger.warn(
        `Deprecated API version v${version} used for ${request.method} ${request.path}`,
      );
    }

    next();
  }
}
