import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import {
  AppUnauthorizedException,
  ErrorCode,
} from '../common/exceptions/app.exceptions';
import { RedisService } from '../redis/redis.service';
import { User } from '../users/entities/user.entity';
import { JwtPayload, TokenPair } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { NonceDto, StellarNetwork } from './dto/nonce.dto';
import { JwtStrategy } from './strategies/jwt.strategy';
import { WalletStrategy } from './strategies/wallet.strategy';

export const NONCE_TTL_SECONDS = Number(process.env.NONCE_TTL_SECONDS ?? 300);
export const LOGIN_ATTEMPT_LIMIT = 10;
export const LOGIN_ATTEMPT_WINDOW_SECONDS = 15 * 60;
export const ACCESS_TOKEN_TTL_SECONDS = Number(
  process.env.JWT_ACCESS_TTL_SECONDS ?? 15 * 60,
);
export const REFRESH_TOKEN_TTL_SECONDS = Number(
  process.env.JWT_REFRESH_TTL_SECONDS ?? 7 * 24 * 60 * 60,
);

interface StoredNonce {
  nonce: string;
  network: StellarNetwork;
  expiresAt: number;
}

const nonceKey = (wallet: string) => `auth:nonce:${wallet}`;
const attemptsKey = (wallet: string) => `auth:login-attempts:${wallet}`;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
    private readonly wallet: WalletStrategy,
    private readonly jwtStrategy: JwtStrategy,
    private readonly audit: AuditService,
  ) {}

  /** Issues a single-use nonce the wallet must sign. */
  async createNonce(dto: NonceDto) {
    const network = this.resolveNetwork(dto.network);
    const nonce = randomBytes(32).toString('hex');
    const stored: StoredNonce = {
      nonce,
      network,
      expiresAt: Date.now() + NONCE_TTL_SECONDS * 1000,
    };
    await this.redis.set(
      nonceKey(dto.walletAddress),
      JSON.stringify(stored),
      NONCE_TTL_SECONDS,
    );
    return { nonce, network, expiresIn: NONCE_TTL_SECONDS };
  }

  async login(dto: LoginDto, ip?: string): Promise<TokenPair> {
    await this.enforceAttemptLimit(dto.walletAddress);

    // The nonce is consumed on every attempt, successful or not.
    const raw = await this.redis.getdel(nonceKey(dto.walletAddress));
    try {
      const user = await this.verifyAndLoadUser(dto, raw);
      await this.audit.record({
        action: 'auth.login.success',
        actorId: user.id,
        targetId: dto.walletAddress,
        metadata: { ip },
      });
      return this.issueTokens(user);
    } catch (error) {
      await this.audit.record({
        action: 'auth.login.failure',
        targetId: dto.walletAddress,
        metadata: {
          ip,
          reason: error instanceof Error ? error.message : 'unknown',
        },
      });
      throw error;
    }
  }

  async refresh(refreshToken: string): Promise<TokenPair> {
    const payload = await this.jwtStrategy.verify(refreshToken, 'refresh');
    const user = await this.users.findOne({ where: { id: payload.sub } });
    if (!user) {
      throw new AppUnauthorizedException('User no longer exists');
    }
    return this.issueTokens(user);
  }

  /** Revokes the presented access token until its natural expiry. */
  async logout(userId: string, jti?: string, iat?: number): Promise<void> {
    if (jti) {
      const issuedAt = iat ?? Math.floor(Date.now() / 1000);
      const ttl = Math.max(
        1,
        issuedAt + ACCESS_TOKEN_TTL_SECONDS - Math.floor(Date.now() / 1000),
      );
      await this.redis.set(`auth:blacklist:${jti}`, '1', ttl);
    }
    await this.audit.record({ action: 'auth.logout', actorId: userId });
  }

  /** Revokes every token issued to the user before this request. */
  async revokeAll(userId: string): Promise<void> {
    const revokedAt = Math.floor(Date.now() / 1000);
    await this.redis.set(
      `auth:user-revoked:${userId}`,
      String(revokedAt),
      REFRESH_TOKEN_TTL_SECONDS,
    );
    await this.audit.record({ action: 'auth.revoke_all', actorId: userId });
  }

  private async verifyAndLoadUser(
    dto: LoginDto,
    raw: string | null,
  ): Promise<User> {
    if (!raw) {
      throw new AppUnauthorizedException(
        'Nonce is missing or already used',
        ErrorCode.NonceExpired,
      );
    }
    const stored = JSON.parse(raw) as StoredNonce;
    if (stored.expiresAt <= Date.now()) {
      throw new AppUnauthorizedException(
        'Nonce has expired',
        ErrorCode.NonceExpired,
      );
    }
    const network = dto.network ?? stored.network;
    if (stored.nonce !== dto.nonce || stored.network !== network) {
      throw new AppUnauthorizedException(
        'Nonce does not match the issued challenge',
        ErrorCode.InvalidSignature,
      );
    }
    if (!this.wallet.verify(dto.walletAddress, dto.nonce, dto.signature)) {
      throw new AppUnauthorizedException(
        'Signature verification failed',
        ErrorCode.InvalidSignature,
      );
    }

    let user = await this.users.findOne({
      where: { walletAddress: dto.walletAddress },
    });
    if (!user) {
      user = this.users.create({
        walletAddress: dto.walletAddress,
        roles: [],
      });
    }
    user.lastLoginAt = new Date();
    return this.users.save(user);
  }

  private async enforceAttemptLimit(walletAddress: string): Promise<void> {
    const key = attemptsKey(walletAddress);
    const attempts = await this.redis.incr(key);
    if (attempts === 1) {
      await this.redis.expire(key, LOGIN_ATTEMPT_WINDOW_SECONDS);
    }
    if (attempts > LOGIN_ATTEMPT_LIMIT) {
      throw new HttpException(
        {
          message: 'Too many login attempts, try again later',
          error: 'Too Many Requests',
          code: ErrorCode.TooManyAttempts,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private resolveNetwork(requested?: StellarNetwork): StellarNetwork {
    const allowed = process.env.STELLAR_NETWORK as StellarNetwork | undefined;
    const network = requested ?? allowed ?? 'testnet';
    if (allowed && network !== allowed) {
      throw new AppUnauthorizedException(
        `This server only accepts ${allowed} wallets`,
      );
    }
    return network;
  }

  private async issueTokens(user: User): Promise<TokenPair> {
    const base = {
      sub: user.id,
      wallet: user.walletAddress,
      roles: (user.roles ?? []).map((role) => role.name),
      status: user.status,
    };
    const access: JwtPayload = { ...base, type: 'access', jti: randomUUID() };
    const refresh: JwtPayload = { ...base, type: 'refresh', jti: randomUUID() };
    return {
      accessToken: await this.jwt.signAsync(access, {
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      }),
      refreshToken: await this.jwt.signAsync(refresh, {
        expiresIn: REFRESH_TOKEN_TTL_SECONDS,
      }),
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    };
  }
}
