import { Injectable } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';

const key = (jti: string) => `auth:blacklist:${jti}`;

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
}
