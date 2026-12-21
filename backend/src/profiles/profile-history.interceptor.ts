import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { ProfileHistoryContext } from './profile-history-context';

@Injectable()
export class ProfileHistoryInterceptor implements NestInterceptor {
  constructor(private readonly historyContext: ProfileHistoryContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request =
      context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    const actor = user
      ? {
          changedBy: user.id,
          changeReason: user.roles.includes('admin')
            ? ('admin_edit' as const)
            : ('user_edit' as const),
        }
      : { changedBy: 'system', changeReason: 'system' as const };

    return new Observable((subscriber) =>
      this.historyContext.run(actor, () =>
        next.handle().subscribe(subscriber),
      ),
    );
  }
}
