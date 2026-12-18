import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { RedisService } from '../../redis/redis.service';

export interface HitResult {
  allowed: boolean;
  /** Requests counted in the current window, including this one if allowed. */
  count: number;
  /** Seconds until the oldest request leaves the window (0 when allowed). */
  retryAfter: number;
}

/**
 * Sliding window log on a Redis sorted set. The whole check-and-add runs in a
 * single Lua script so concurrent requests cannot both slip under the limit.
 */
const SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, count, tonumber(oldest[2])}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, count + 1, 0}
`;

@Injectable()
export class SlidingWindowService {
  constructor(private readonly redis: RedisService) {}

  async hit(
    key: string,
    limit: number,
    ttlSeconds: number,
    now = Date.now(),
  ): Promise<HitResult> {
    const windowMs = ttlSeconds * 1000;
    const [allowed, count, oldest] = (await this.redis.client.eval(
      SCRIPT,
      1,
      key,
      now,
      windowMs,
      limit,
      `${now}:${randomUUID()}`,
    )) as [number, number, number];

    if (allowed === 1) {
      return { allowed: true, count, retryAfter: 0 };
    }
    const retryAfter = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, count, retryAfter };
  }
}
