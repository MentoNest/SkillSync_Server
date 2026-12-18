import { resolveSeedConfig, TEST_ADMIN_WALLET } from './seed.config';
import { SeedService } from './seed.service';

describe('resolveSeedConfig', () => {
  it('is disabled by DISABLE_SEED=true', () => {
    expect(resolveSeedConfig({ DISABLE_SEED: 'true' }).enabled).toBe(false);
  });

  it('uses DEFAULT_ADMIN_WALLET outside tests', () => {
    expect(
      resolveSeedConfig({ DEFAULT_ADMIN_WALLET: 'GABC' }).adminWallet,
    ).toBe('GABC');
  });

  it('uses separate seed data in the test environment', () => {
    expect(
      resolveSeedConfig({ NODE_ENV: 'test', DEFAULT_ADMIN_WALLET: 'GABC' })
        .adminWallet,
    ).toBe(TEST_ADMIN_WALLET);
  });
});

describe('SeedService.seedAdmin', () => {
  function fakeManager(existingRoles: { id: string }[]) {
    const role = { id: 'role-1', name: 'admin' };
    const user = { id: 'user-1', roles: existingRoles };
    const builder: Record<string, jest.Mock> = {};
    for (const name of ['insert', 'into', 'values', 'orIgnore']) {
      builder[name] = jest.fn(() => builder);
    }
    builder.execute = jest.fn().mockResolvedValue(undefined);
    return {
      manager: {
        createQueryBuilder: () => builder,
        findOneByOrFail: jest.fn().mockResolvedValue(role),
        findOneOrFail: jest.fn().mockResolvedValue(user),
        save: jest.fn(),
      },
      user,
      builder,
    };
  }
  const serviceFor = (manager: unknown) =>
    new SeedService({
      transaction: (work: (m: unknown) => unknown) => work(manager),
    } as never);

  it('links the admin role when missing', async () => {
    const { manager, user } = fakeManager([]);
    await expect(serviceFor(manager).seedAdmin('GABC')).resolves.toBe(true);
    expect(manager.save).toHaveBeenCalledWith(user);
    expect(user.roles).toHaveLength(1);
  });

  it('is a no-op when the admin already holds the role', async () => {
    const { manager, builder } = fakeManager([{ id: 'role-1' }]);
    await expect(serviceFor(manager).seedAdmin('GABC')).resolves.toBe(false);
    expect(manager.save).not.toHaveBeenCalled();
    expect(builder.orIgnore).toHaveBeenCalled();
  });
});
