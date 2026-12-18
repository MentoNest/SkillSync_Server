import { Injectable } from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

const key = (userId: string) => `auth:tokens-valid-after:${userId}`;
/** Longer than the longest refresh token so the marker outlives every old token. */
const MARKER_TTL_SECONDS = 8 * 24 * 60 * 60;

/**
 * Invalidates every token issued before "now" for a user, so suspended or
 * deleted users lose their sessions immediately.
 */
@Injectable()
export class SessionInvalidationService {
  constructor(private readonly redis: RedisService) {}

  async invalidateAll(userId: string, now = Date.now()): Promise<void> {
    await this.redis.set(key(userId), String(Math.floor(now / 1000)), MARKER_TTL_SECONDS);
  }

  /** `iat` is the token's issued-at in seconds. */
  async isTokenValid(userId: string, iat?: number): Promise<boolean> {
    const marker = await this.redis.get(key(userId));
    if (!marker) return true;
    return iat !== undefined && iat > Number(marker);
  }
}
