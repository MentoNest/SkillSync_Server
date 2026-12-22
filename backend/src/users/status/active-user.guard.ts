import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthenticatedRequest } from '../../common/auth/auth-user';
import { UserStatus } from '../enums/user-status.enum';
import { SessionInvalidationService } from './session-invalidation.service';

/**
 * Rejects non-active users (status comes from the JWT payload) and tokens
 * issued before the user's sessions were invalidated. Apply after the JWT guard.
 */
@Injectable()
export class ActiveUserGuard implements CanActivate {
  constructor(private readonly sessions: SessionInvalidationService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new UnauthorizedException('Authentication required');

    if (user.status !== UserStatus.Active) {
      throw new ForbiddenException({
        message: `Account is ${user.status}`,
        code: 'account_not_active',
        status: user.status,
      });
    }
    if (!(await this.sessions.isTokenValid(user.id, user.iat))) {
      throw new UnauthorizedException({
        message: 'Session was invalidated, please sign in again',
        code: 'session_invalidated',
      });
    }
    return true;
  }
}
