import { ExecutionContext } from '@nestjs/common';
import { defaultStatusForNewUser, UserStatus } from '../enums/user-status.enum';
import { ActiveUserGuard } from './active-user.guard';
import { SessionInvalidationService } from './session-invalidation.service';
import { assertTransition, canTransition } from './status-transitions';
import { UserStatusService } from './user-status.service';
import { onlyActiveUsers } from './only-active';

describe('status transitions', () => {
  it('allows the documented transitions', () => {
    expect(canTransition(UserStatus.Active, UserStatus.Suspended)).toBe(true);
    expect(canTransition(UserStatus.Suspended, UserStatus.Active)).toBe(true);
    expect(canTransition(UserStatus.PendingVerification, UserStatus.Active)).toBe(true);
  });

  it('never leaves deleted', () => {
    for (const next of Object.values(UserStatus)) {
      expect(canTransition(UserStatus.Deleted, next)).toBe(false);
    }
    expect(() => assertTransition(UserStatus.Deleted, UserStatus.Active)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  it('does not allow a no-op or going back to pending', () => {
    expect(canTransition(UserStatus.Active, UserStatus.Active)).toBe(false);
    expect(canTransition(UserStatus.Active, UserStatus.PendingVerification)).toBe(false);
  });
});

describe('defaultStatusForNewUser', () => {
  it('is pending_verification only when email verification is enabled', () => {
    expect(defaultStatusForNewUser({})).toBe(UserStatus.Active);
    expect(defaultStatusForNewUser({ EMAIL_VERIFICATION_ENABLED: 'true' })).toBe(
      UserStatus.PendingVerification,
    );
  });
});

describe('ActiveUserGuard', () => {
  const contextFor = (user?: object) =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;
  const guardWith = (valid = true) =>
    new ActiveUserGuard({
      isTokenValid: jest.fn().mockResolvedValue(valid),
    } as unknown as SessionInvalidationService);

  it('lets active users through', async () => {
    await expect(
      guardWith().canActivate(contextFor({ id: 'u', status: UserStatus.Active })),
    ).resolves.toBe(true);
  });

  it.each([UserStatus.Suspended, UserStatus.Deleted, UserStatus.PendingVerification])(
    'rejects %s users with 403',
    async (status) => {
      await expect(
        guardWith().canActivate(contextFor({ id: 'u', status })),
      ).rejects.toMatchObject({ status: 403 });
    },
  );

  it('rejects tokens issued before the sessions were invalidated', async () => {
    await expect(
      guardWith(false).canActivate(contextFor({ id: 'u', status: UserStatus.Active })),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('requires an authenticated user', async () => {
    await expect(guardWith().canActivate(contextFor())).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe('SessionInvalidationService', () => {
  it('treats only tokens issued after the marker as valid', async () => {
    const store = new Map<string, string>();
    const redis = {
      set: async (k: string, v: string) => void store.set(k, v),
      get: async (k: string) => store.get(k) ?? null,
    };
    const service = new SessionInvalidationService(redis as never);
    expect(await service.isTokenValid('u', 100)).toBe(true);
    await service.invalidateAll('u', 200_000);
    expect(await service.isTokenValid('u', 150)).toBe(false);
    expect(await service.isTokenValid('u', 250)).toBe(true);
    expect(await service.isTokenValid('u', undefined)).toBe(false);
  });
});

describe('UserStatusService', () => {
  function setup(user: Partial<{ status: UserStatus }> | null) {
    const users = {
      findOne: jest.fn().mockResolvedValue(user),
      save: jest.fn(async (value) => value),
    };
    const audit = { record: jest.fn() };
    const sessions = { invalidateAll: jest.fn() };
    return {
      users,
      audit,
      sessions,
      service: new UserStatusService(users as never, audit as never, sessions as never),
    };
  }

  it('changes status, audits it and ends sessions when leaving active', async () => {
    const { service, audit, sessions } = setup({ status: UserStatus.Active });
    const result = await service.changeStatus('u1', UserStatus.Suspended, 'admin');
    expect(result.status).toBe(UserStatus.Suspended);
    expect(sessions.invalidateAll).toHaveBeenCalledWith('u1');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: { from: UserStatus.Active, to: UserStatus.Suspended },
      }),
    );
  });

  it('does not invalidate sessions when reactivating', async () => {
    const { service, sessions } = setup({ status: UserStatus.Suspended });
    await service.changeStatus('u1', UserStatus.Active, 'admin');
    expect(sessions.invalidateAll).not.toHaveBeenCalled();
  });

  it('rejects invalid transitions and unknown users', async () => {
    await expect(
      setup({ status: UserStatus.Deleted }).service.changeStatus(
        'u1',
        UserStatus.Active,
        'admin',
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      setup(null).service.changeStatus('u1', UserStatus.Active, 'admin'),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('onlyActiveUsers', () => {
  it('adds the status predicate', () => {
    const qb = { andWhere: jest.fn().mockReturnThis() };
    onlyActiveUsers(qb as never, 'user');
    expect(qb.andWhere).toHaveBeenCalledWith('user.status = :activeStatus', {
      activeStatus: UserStatus.Active,
    });
  });
});
