import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  AppUnauthorizedException,
  ErrorCode,
} from '../../common/exceptions/app.exceptions';
import { AuthUser, JwtPayload } from '../auth.types';

@Injectable()
export class JwtStrategy {
  constructor(private readonly jwt: JwtService) {}

  extractToken(authorization?: string): string | null {
    if (!authorization) return null;
    const [scheme, token] = authorization.split(' ');
    return scheme?.toLowerCase() === 'bearer' && token ? token : null;
  }

  async verify(token: string, type: JwtPayload['type']): Promise<JwtPayload> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token);
    } catch (error) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw new AppUnauthorizedException('Token has expired', ErrorCode.TokenExpired);
      }
      throw new AppUnauthorizedException('Invalid token', ErrorCode.InvalidToken);
    }
    if (payload.type !== type) {
      throw new AppUnauthorizedException(`Expected a ${type} token`);
    }
    return payload;
  }

  toUser(payload: JwtPayload): AuthUser {
    return {
      id: payload.sub,
      wallet: payload.wallet,
      roles: payload.roles,
      jti: payload.jti,
      status: payload.status,
      iat: payload.iat,
    };
  }
}
