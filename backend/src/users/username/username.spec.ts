import { defaultDisplayName } from './display-name';
import {
  cooldownDays,
  normalizeUsername,
  validateUsername,
} from './username.rules';
import { UsernameService } from './username.service';

const DAY = 24 * 60 * 60 * 1000;

describe('validateUsername', () => {
  it.each(['abc', 'alice_01', 'a-b-c', 'A'.repeat(30)])('accepts %s', (name) => {
    expect(validateUsername(name)).toBeNull();
  });

  it.each([
    ['ab', 'length'],
    ['a'.repeat(31), 'length'],
    ['has space', 'letters'],
    ['emoji😀name', 'letters'],
    ['double__under', 'consecutive'],
    ['dash--dash', 'consecutive'],
    ['mixed_-x', 'consecutive'],
    ['admin', 'reserved'],
    ['ADMIN', 'reserved'],
  ])('rejects %s', (name, fragment) => {
    expect(validateUsername(name)).toEqual(expect.stringContaining(fragment));
  });
});

describe('helpers', () => {
  it('normalizes to lowercase', () => {
    expect(normalizeUsername('  Alice_One ')).toBe('alice_one');
  });
  it('defaults the display name to the wallet prefix', () => {
    expect(defaultDisplayName('GABCDEFGHIJKLMNOP')).toBe('GABCDEFG');
  });
  it('reads the cooldown from env with a 30 day default', () => {
    expect(cooldownDays({})).toBe(30);
    expect(cooldownDays({ USERNAME_COOLDOWN_DAYS: '7' })).toBe(7);
  });
});

describe('UsernameService', () => {
  function setup(user: Record<string, unknown> | null, taken = false) {
    const users = {
      findOne: jest.fn().mockResolvedValue(user),
      exists: jest.fn().mockResolvedValue(taken),
      save: jest.fn(async (value) => value),
    };
    const audit = { record: jest.fn() };
    return {
      users,
      audit,
      service: new UsernameService(users as never, audit as never),
    };
  }
  const now = new Date('2026-06-01T00:00:00.000Z');

  it('reports availability and the reason when unavailable', async () => {
    expect(await setup(null).service.isAvailable('alice')).toEqual({
      username: 'alice',
      available: true,
    });
    expect(await setup(null, true).service.isAvailable('alice')).toMatchObject({
      available: false,
      reason: 'Username is already taken',
    });
    expect(await setup(null).service.isAvailable('a')).toMatchObject({
      available: false,
    });
  });

  it('sets the first username without a cooldown and audits it', async () => {
    const { service, audit } = setup({ id: 'u1', username: null, usernameChangedAt: null });
    const result = await service.change('u1', 'Alice_One', now);
    expect(result.username).toBe('alice_one');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'user.username_changed',
        metadata: { from: null, to: 'alice_one' },
      }),
    );
  });

  it('enforces the 30 day cooldown between changes', async () => {
    const recent = {
      id: 'u1',
      username: 'old_name',
      usernameChangedAt: new Date(now.getTime() - 10 * DAY),
    };
    const error = await setup(recent).service.change('u1', 'new_name', now).catch((e) => e);
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toMatchObject({
      code: 'username_cooldown',
      nextChangeAt: new Date(now.getTime() + 20 * DAY).toISOString(),
    });

    const old = { ...recent, usernameChangedAt: new Date(now.getTime() - 31 * DAY) };
    await expect(setup(old).service.change('u1', 'new_name', now)).resolves.toMatchObject({
      username: 'new_name',
    });
  });

  it('maps a database unique violation to 409', async () => {
    const { service, users } = setup({ id: 'u1', username: null, usernameChangedAt: null });
    users.save.mockRejectedValue({ code: '23505' });
    await expect(service.change('u1', 'taken_name', now)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('rejects invalid and unchanged usernames', async () => {
    await expect(setup(null).service.change('u1', 'a__b', now)).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      setup({ id: 'u1', username: 'same_name', usernameChangedAt: null }).service.change(
        'u1',
        'SAME_NAME',
        now,
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('resolves ids directly and usernames through the database', async () => {
    const id = '3f2b8a1e-1111-4222-8333-444455556666';
    const { service, users } = setup({ id });
    expect(await service.resolveUserId(id)).toBe(id);
    expect(users.findOne).not.toHaveBeenCalled();
    expect(await service.resolveUserId('Alice')).toBe(id);
    expect(users.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { username: 'alice' } }),
    );
    await expect(setup(null).service.resolveUserId('ghost')).rejects.toMatchObject({
      status: 404,
    });
  });
});
