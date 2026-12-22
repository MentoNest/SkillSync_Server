import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { UserStatus } from '../../users/enums/user-status.enum';

/** What the JWT guard is expected to attach to `req.user` (status comes from the token payload). */
export interface AuthUser {
  id: string;
  wallet: string;
  roles: string[];
  status: UserStatus;
  /** Token issued-at, seconds since epoch. */
  iat?: number;
  /** Unique access-token id, used for logout revocation. */
  jti?: string;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new UnauthorizedException('Authentication required');
    return user;
  },
);
