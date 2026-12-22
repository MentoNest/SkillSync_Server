import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  AppUnauthorizedException,
  ErrorCode,
} from '../../common/exceptions/app.exceptions';
import { AuthUser } from '../auth.types';
import { OPTIONAL_AUTH_KEY } from '../decorators/optional-auth.decorator';
import { JwtStrategy } from '../strategies/jwt.strategy';
import { TokenBlacklistService } from '../token-blacklist.service';

export type AuthenticatedRequest = Request & { user?: AuthUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly strategy: JwtStrategy,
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
      // Optional routes treat a missing or bad token as an anonymous caller.
      if (!optional) throw error;
      request.user = undefined;
    }
    return true;
  }

  private async authenticate(request: Request): Promise<AuthUser> {
    const token = this.strategy.extractToken(request.headers.authorization);
    if (!token) {
      throw new AppUnauthorizedException(
        'Missing bearer token',
        ErrorCode.MissingToken,
      );
    }
    const payload = await this.strategy.verify(token, 'access');
    if (payload.jti && (await this.blacklist.isRevoked(payload.jti))) {
      throw new AppUnauthorizedException(
        'Token has been revoked',
        ErrorCode.TokenRevoked,
      );
    }
    if (await this.blacklist.isUserRevoked(payload.sub, payload.iat)) {
      throw new AppUnauthorizedException(
        'Token has been revoked',
        ErrorCode.TokenRevoked,
      );
    }
    return this.strategy.toUser(payload);
  }
}
