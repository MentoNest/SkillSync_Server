import { AccountService, graceDays, restorableUntil } from './account.service';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { User } from '../users/entities/user.entity';
import { UserStatus } from '../users/enums/user-status.enum';

const DAY = 24 * 60 * 60 * 1000;

describe('grace period helpers', () => {
  it('defaults to 30 days and honours DELETE_GRACE_DAYS', () => {
    expect(graceDays({})).toBe(30);
    expect(graceDays({ DELETE_GRACE_DAYS: '7' })).toBe(7);
    expect(graceDays({ DELETE_GRACE_DAYS: 'nope' })).toBe(30);
  });

  it('computes the restore deadline', () => {
    const deletedAt = new Date('2026-01-01T00:00:00.000Z');
    expect(restorableUntil(deletedAt, 30).toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
  });
});

describe('AccountService', () => {
  function setup(user: Partial<User> | null) {
    const manager = {
      findOne: jest.fn().mockResolvedValue(user),
      update: jest.fn(),
      softDelete: jest.fn(),
      restore: jest.fn(),
      delete: jest.fn(),
    };
    const dataSource = {
      transaction: (work: (m: unknown) => unknown) => work(manager),
    };
    const audit = { record: jest.fn() };
    const publicProfiles = { invalidate: jest.fn() };
    const service = new AccountService(
      dataSource as never,
      audit as never,
      publicProfiles as never,
    );
    return { service, manager, audit, publicProfiles };
  }

  it('soft deletes the user and cascades to both profiles', async () => {
    const { service, manager, audit, publicProfiles } = setup({ id: 'u1' });
    const result = await service.softDelete('u1');

    expect(manager.update).toHaveBeenCalledWith(
      User,
      { id: 'u1' },
      { status: UserStatus.Deleted },
    );
    expect(manager.softDelete).toHaveBeenCalledWith(User, { id: 'u1' });
    expect(manager.softDelete).toHaveBeenCalledWith(MentorProfile, { userId: 'u1' });
    expect(manager.softDelete).toHaveBeenCalledWith(MenteeProfile, { userId: 'u1' });
    expect(result.restorableUntil.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'account.deleted' }),
    );
    expect(publicProfiles.invalidate).toHaveBeenCalledWith('u1');
  });

  it('restores inside the grace period', async () => {
    const { service, manager } = setup({
      id: 'u1',
      deletedAt: new Date(Date.now() - 5 * DAY),
    });
    await service.restore('u1');
    expect(manager.restore).toHaveBeenCalledWith(User, { id: 'u1' });
    expect(manager.restore).toHaveBeenCalledWith(MentorProfile, { userId: 'u1' });
    expect(manager.update).toHaveBeenCalledWith(
      User,
      { id: 'u1' },
      { status: UserStatus.Active },
    );
  });

  it('refuses a user restore after the grace period but allows admins', async () => {
    const old = { id: 'u1', deletedAt: new Date(Date.now() - 45 * DAY) };
    await expect(setup(old).service.restore('u1')).rejects.toMatchObject({
      status: 403,
    });
    const admin = setup(old);
    await expect(admin.service.restore('u1', 'admin-1')).resolves.toBeUndefined();
    expect(admin.manager.restore).toHaveBeenCalled();
  });

  it('404s when there is nothing to restore', async () => {
    await expect(setup(null).service.restore('u1')).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      setup({ id: 'u1', deletedAt: null }).service.restore('u1'),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('blocks login for deleted accounts with reactivation instructions', () => {
    const { service } = setup(null);
    const inGrace = () =>
      service.assertCanLogin({ deletedAt: new Date(Date.now() - DAY) });
    expect(inGrace).toThrow(expect.objectContaining({ status: 403 }));
    try {
      inGrace();
    } catch (error) {
      const body = (error as { getResponse(): Record<string, unknown> }).getResponse();
      expect(body.code).toBe('account_deleted');
      expect(String(body.message)).toContain('/user/account/restore');
      expect(body.restorableUntil).toEqual(expect.any(String));
    }
    expect(() => service.assertCanLogin({ deletedAt: null })).not.toThrow();
  });

  it('only permanently deletes after the grace period', async () => {
    const recent = setup({ id: 'u1', deletedAt: new Date(Date.now() - DAY) });
    await expect(recent.service.permanentlyDelete('u1', 'a')).rejects.toMatchObject({
      status: 403,
    });
    expect(recent.manager.delete).not.toHaveBeenCalled();

    const old = setup({ id: 'u1', deletedAt: new Date(Date.now() - 31 * DAY) });
    await old.service.permanentlyDelete('u1', 'admin-1');
    expect(old.manager.delete).toHaveBeenCalledWith(User, { id: 'u1' });
    expect(old.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'account.permanently_deleted' }),
    );
  });
});
