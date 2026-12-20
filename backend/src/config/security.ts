import type { INestApplication } from '@nestjs/common';
import helmet from 'helmet';

/**
 * Adds standard security response headers. CSP is enabled in production only
 * because it interferes with Swagger UI during local development.
 */
export function configureSecurityHeaders(
  app: Pick<INestApplication, 'use'>,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  const isProduction = nodeEnv === 'production';
  app.use(
    helmet({
      contentSecurityPolicy: isProduction ? undefined : false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      frameguard: { action: 'deny' },
      hsts: isProduction
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
    }),
  );
}
