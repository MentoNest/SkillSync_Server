import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthErrorCode, AuthUser, JwtPayload } from '../auth.types';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { TokenBlacklistService } from '../token-blacklist.service';

export type AuthenticatedRequest = Request & { user?: AuthUser };

function reject(code: AuthErrorCode, message: string): never {
  throw new UnauthorizedException({ message, error: 'Unauthorized', code });
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly blacklist: TokenBlacklistService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const optional = this.reflector.getAllAndOverride<boolean | undefined>(
      OPTIONAL_AUTH_KEY,
      [context.getHandler(), context.getClass()],
    );

    try {
      request.user = await this.authenticate(request);
    } catch (error) {
      if (!optional) throw error;
      request.user = undefined;
    }
    return true;
  }

  private async authenticate(request: Request): Promise<AuthUser> {
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      reject('missing_token', 'Missing bearer token');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        reject('token_expired', 'Token has expired');
      }
      reject('invalid_token', 'Invalid token');
    }

    if (payload.jti && (await this.blacklist.isRevoked(payload.jti))) {
      reject('token_revoked', 'Token has been revoked');
    }
    return {
      id: payload.sub,
      wallet: payload.wallet,
      roles: payload.roles ?? [],
      jti: payload.jti,
    };
  }
}
