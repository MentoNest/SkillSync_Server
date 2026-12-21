import { ExecutionContext } from '@nestjs/common';
import { defer, lastValueFrom, of } from 'rxjs';
import { ProfileHistoryContext } from './profile-history-context';
import { ProfileHistoryInterceptor } from './profile-history.interceptor';

describe('ProfileHistoryInterceptor', () => {
  it.each([
    { id: 'user-1', roles: ['mentee'], changeReason: 'user_edit' },
    { id: 'admin-1', roles: ['admin'], changeReason: 'admin_edit' },
  ])('propagates the authenticated actor', async ({ id, roles, changeReason }) => {
    const historyContext = new ProfileHistoryContext();
    const interceptor = new ProfileHistoryInterceptor(historyContext);
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({
        getRequest: () => ({ user: { id, roles } }),
      }),
    } as unknown as ExecutionContext;

    await expect(
      lastValueFrom(
        interceptor.intercept(context, {
          handle: () => defer(() => of(historyContext.current())),
        }),
      ),
    ).resolves.toEqual({ changedBy: id, changeReason });
  });
});
