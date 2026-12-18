import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UserStatus } from '../enums/user-status.enum';
import { SuspendUserDto } from './suspension.dto';
import { isExpired, SuspensionService } from './suspension.service';
import { UserSuspension } from './user-suspension.entity';

const DAY = 24 * 60 * 60 * 1000;

function setup(options: {
  user?: { id: string; status: UserStatus } | null;
  active?: Partial<UserSuspension> | null;
}) {
  const users = {
    findOne: jest.fn().mockResolvedValue(
      options.user === undefined ? { id: 'u1', status: UserStatus.Active } : options.user,
    ),
    save: jest.fn(async (value) => value),
    update: jest.fn(),
  };
  const suspensions = {
    findOne: jest.fn().mockResolvedValue(options.active ?? null),
    find: jest.fn(),
    create: jest.fn((value) => value),
    save: jest.fn(async (value) => value),
  };
  const audit = { record: jest.fn() };
  const sessions = { invalidateAll: jest.fn() };
  const notifications = { sendSuspensionEmail: jest.fn() };
  const service = new SuspensionService(
    users as never,
    suspensions as never,
    audit as never,
    sessions as never,
    notifications as never,
  );
  return { service, users, suspensions, audit, sessions, notifications };
}

describe('SuspendUserDto', () => {
  const run = (input: object) => validate(plainToInstance(SuspendUserDto, input));
  it('accepts temporary and permanent suspensions', async () => {
    expect(await run({ reason: 'spam', durationDays: 7 })).toHaveLength(0);
    expect(await run({ reason: 'spam', durationDays: null })).toHaveLength(0);
    expect(await run({ reason: 'spam' })).toHaveLength(0);
  });
  it('rejects bad durations and missing reasons', async () => {
    expect((await run({ reason: 'spam', durationDays: 0 })).length).toBeGreaterThan(0);
    expect((await run({ durationDays: 3 })).length).toBeGreaterThan(0);
  });
});

describe('SuspensionService.suspend', () => {
  it('creates a dated suspension, flips status, ends sessions, audits and notifies', async () => {
    const { service, users, sessions, audit, notifications } = setup({});
    const result = await service.suspend('u1', 'admin', { reason: 'abuse', durationDays: 7 });

    const until = result.suspendedUntil!.getTime();
    expect(until).toBeGreaterThan(Date.now() + 6.9 * DAY);
    expect(until).toBeLessThan(Date.now() + 7.1 * DAY);
    expect(users.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: UserStatus.Suspended }),
    );
    expect(sessions.invalidateAll).toHaveBeenCalledWith('u1');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.suspended' }),
    );
    expect(notifications.sendSuspensionEmail).toHaveBeenCalled();
  });

  it('stores a permanent suspension when duration is null', async () => {
    const { service } = setup({});
    const result = await service.suspend('u1', 'admin', { reason: 'abuse', durationDays: null });
    expect(result.suspendedUntil).toBeNull();
  });

  it('rejects double suspension and unknown users', async () => {
    await expect(
      setup({ active: { id: 's1' } }).service.suspend('u1', 'a', { reason: 'abuse' }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      setup({ user: null }).service.suspend('u1', 'a', { reason: 'abuse' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('does not suspend deleted users', async () => {
    await expect(
      setup({ user: { id: 'u1', status: UserStatus.Deleted } }).service.suspend(
        'u1',
        'a',
        { reason: 'abuse' },
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('suspension expiry and login', () => {
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('isExpired handles temporary and permanent suspensions', () => {
    expect(isExpired({ suspendedUntil: null } as UserSuspension, now)).toBe(false);
    expect(
      isExpired({ suspendedUntil: new Date(now.getTime() - 1) } as UserSuspension, now),
    ).toBe(true);
    expect(
      isExpired({ suspendedUntil: new Date(now.getTime() + 1) } as UserSuspension, now),
    ).toBe(false);
  });

  it('blocks login with the reason and end date', async () => {
    const until = new Date(now.getTime() + DAY);
    const { service } = setup({
      active: { userId: 'u1', reason: 'abuse', suspendedUntil: until },
    });
    const error = await service.assertLoginAllowed('u1', now).catch((e) => e);
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({
      code: 'account_suspended',
      reason: 'abuse',
      suspendedUntil: until.toISOString(),
    });
  });

  it('lifts an expired suspension at login and allows it', async () => {
    const { service, suspensions, users, audit } = setup({
      active: {
        userId: 'u1',
        reason: 'abuse',
        suspendedUntil: new Date(now.getTime() - DAY),
      },
    });
    await expect(service.assertLoginAllowed('u1', now)).resolves.toBeUndefined();
    expect(suspensions.save).toHaveBeenCalledWith(
      expect.objectContaining({ liftedAt: expect.any(Date), liftedBy: null }),
    );
    expect(users.update).toHaveBeenCalledWith(
      { id: 'u1', status: UserStatus.Suspended },
      { status: UserStatus.Active },
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.suspension_expired' }),
    );
  });

  it('allows users with no suspension', async () => {
    await expect(setup({}).service.assertLoginAllowed('u1')).resolves.toBeUndefined();
  });

  it('keeps permanent suspensions in force', async () => {
    const { service } = setup({
      active: { userId: 'u1', reason: 'abuse', suspendedUntil: null },
    });
    await expect(service.assertLoginAllowed('u1', now)).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('SuspensionService.unsuspend / list', () => {
  it('lifts the suspension and audits it', async () => {
    const { service, suspensions, audit } = setup({ active: { userId: 'u1' } });
    await service.unsuspend('u1', 'admin');
    expect(suspensions.save).toHaveBeenCalledWith(
      expect.objectContaining({ liftedBy: 'admin' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'user.unsuspended' }),
    );
  });

  it('404s when nothing is active', async () => {
    await expect(setup({}).service.unsuspend('u1', 'admin')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('lists only suspensions still in force', async () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const { service, suspensions } = setup({});
    suspensions.find.mockResolvedValue([
      { id: 'a', suspendedUntil: null },
      { id: 'b', suspendedUntil: new Date(now.getTime() - 1) },
      { id: 'c', suspendedUntil: new Date(now.getTime() + DAY) },
    ]);
    const list = await service.listCurrentlySuspended(now);
    expect(list.map((s) => s.id)).toEqual(['a', 'c']);
  });
});
