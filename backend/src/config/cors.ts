import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export const CORS_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
export const CORS_ALLOWED_HEADERS = [
  'Content-Type',
  'Authorization',
  'X-Request-Id',
  'Idempotency-Key',
];
export const CORS_EXPOSED_HEADERS = [
  'X-Request-Id',
  'Retry-After',
  'X-RateLimit-Limit',
  'X-RateLimit-Remaining',
];

const LOCAL_DEFAULTS = ['http://localhost:3000', 'http://localhost:5173'];

export interface ParsedCorsConfig {
  origins: string[];
  allowAll: boolean;
  credentials: boolean;
}

export function parseCorsOrigins(
  env: NodeJS.ProcessEnv = process.env,
): ParsedCorsConfig {
  const configured = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  const isProduction = env.NODE_ENV === 'production';
  const origins = configured.length > 0 ? configured : isProduction ? [] : LOCAL_DEFAULTS;
  const allowAll = origins.includes('*');

  if (isProduction && allowAll) {
    throw new Error('CORS_ORIGINS must not contain "*" in production');
  }
  if (isProduction && origins.length === 0) {
    throw new Error('CORS_ORIGINS must list at least one origin in production');
  }

  return {
    origins,
    allowAll,
    // Browsers reject credentialed requests against a wildcard origin.
    credentials: !allowAll,
  };
}

export function createCorsOptions(env: NodeJS.ProcessEnv = process.env): CorsOptions {
  const config = parseCorsOrigins(env);
  return {
    origin: (origin, callback) => {
      // Non-browser clients (health probes, servers) send no Origin header.
      if (!origin || config.allowAll || config.origins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error(`Origin ${origin} is not allowed by CORS`), false);
    },
    credentials: config.credentials,
    methods: CORS_METHODS,
    allowedHeaders: CORS_ALLOWED_HEADERS,
    exposedHeaders: CORS_EXPOSED_HEADERS,
    maxAge: 86_400,
    optionsSuccessStatus: 204,
    preflightContinue: false,
  };
}
