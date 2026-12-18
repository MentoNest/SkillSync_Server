import { SetMetadata } from '@nestjs/common';

export const THROTTLE_KEY = 'throttle:options';

export interface ThrottleOptions {
  limit: number;
  /** Window length in seconds. */
  ttl: number;
}

/** `@Throttle(10, 60)` allows 10 requests per 60 seconds. */
export const Throttle = (limit: number, ttl: number) =>
  SetMetadata(THROTTLE_KEY, { limit, ttl } satisfies ThrottleOptions);
