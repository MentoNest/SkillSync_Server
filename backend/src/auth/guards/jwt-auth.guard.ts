import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AppUnauthorizedException } from '../../common/exceptions/app.exceptions';
import { AuthUser } from '../auth.types';
import { JwtStrategy } from '../strategies/jwt.strategy';

export type AuthenticatedRequest = Request & { user?: AuthUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly strategy: JwtStrategy) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = this.strategy.extractToken(request.headers.authorization);
    if (!token) {
      throw new AppUnauthorizedException('Missing bearer token');
    }
    const payload = await this.strategy.verify(token, 'access');
    request.user = this.strategy.toUser(payload);
    return true;
  }
}
