import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

const key = (jti: string) => `auth:blacklist:${jti}`;
const userKey = (userId: string) => `auth:user-revoked:${userId}`;

@Injectable()
export class TokenBlacklistService {
  constructor(private readonly redis: RedisService) {}

  /** Revoke a token until it would have expired anyway (`exp` is in seconds). */
  async revoke(jti: string, exp: number): Promise<void> {
    const ttl = Math.max(1, exp - Math.floor(Date.now() / 1000));
    await this.redis.set(key(jti), '1', ttl);
  }

  async isRevoked(jti: string): Promise<boolean> {
    return (await this.redis.get(key(jti))) !== null;
  }

  async isUserRevoked(userId: string, issuedAt?: number): Promise<boolean> {
    const revokedAt = await this.redis.get(userKey(userId));
    if (revokedAt === null) return false;
    return issuedAt === undefined || issuedAt <= Number(revokedAt);
  }
}
