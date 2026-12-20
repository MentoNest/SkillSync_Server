import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { User } from '../users/entities/user.entity';
import { DEMO_ACCOUNTS } from './demo-accounts';
import { resolveSeedConfig, TEST_ADMIN_WALLET } from './seed.config';
import { SeedService } from './seed.service';

describe('resolveSeedConfig', () => {
  it('is disabled by DISABLE_SEED=true', () => {
    const config = resolveSeedConfig({ DISABLE_SEED: 'true' });
    expect(config.enabled).toBe(false);
    expect(config.demoAccounts).toBe(false);
  });

  it('enables demo accounts by default outside production', () => {
    expect(resolveSeedConfig({ NODE_ENV: 'development' }).demoAccounts).toBe(true);
    expect(resolveSeedConfig({ NODE_ENV: 'test' }).demoAccounts).toBe(true);
  });

  it('disables demo accounts in production unless explicitly allowed', () => {
    expect(resolveSeedConfig({ NODE_ENV: 'production' }).demoAccounts).toBe(false);
    expect(
      resolveSeedConfig({
        NODE_ENV: 'production',
        SEED_DEMO_ACCOUNTS: 'true',
      }).demoAccounts,
    ).toBe(false);
    expect(
      resolveSeedConfig({
        NODE_ENV: 'production',
        SEED_DEMO_ACCOUNTS: 'true',
        ALLOW_DEMO_SEED_IN_PRODUCTION: 'true',
      }).demoAccounts,
    ).toBe(true);
  });

  it('can be explicitly disabled outside production', () => {
    expect(
      resolveSeedConfig({
        NODE_ENV: 'development',
        SEED_DEMO_ACCOUNTS: 'false',
      }).demoAccounts,
    ).toBe(false);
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

describe('DEMO_ACCOUNTS', () => {
  it('defines deterministic admin, mentor and mentee accounts', () => {
    expect(DEMO_ACCOUNTS.map((account) => account.key)).toEqual([
      'admin',
      'mentor',
      'mentee',
    ]);
    for (const account of DEMO_ACCOUNTS) {
      expect(account.walletAddress).toMatch(/^G[A-Z2-7]{55}$/);
      expect(account.username).toMatch(/^[a-z0-9_]+$/);
      expect(account.email).toMatch(/@example\.com$/);
    }
    expect(DEMO_ACCOUNTS.filter((account) => account.mentorProfile)).toHaveLength(1);
    expect(DEMO_ACCOUNTS.filter((account) => account.menteeProfile)).toHaveLength(1);
  });

  it('includes a verified mentor profile with skills and availability', () => {
    const mentor = DEMO_ACCOUNTS.find((account) => account.key === 'mentor')!;
    expect(mentor.roles).toEqual(['mentor']);
    expect(mentor.mentorProfile).toMatchObject({
      isVerified: true,
      skills: expect.arrayContaining(['Stellar', 'Rust']),
    });
    expect(mentor.mentorProfile!.availabilitySlots.length).toBeGreaterThan(0);
  });
});

describe('SeedService.seedDemoAccounts', () => {
  function fakeDemoManager() {
    const roles = new Map<string, { id: string; name: string }>();
    const users = new Map<string, Record<string, any>>();
    const mentorProfiles = new Map<string, unknown>();
    const menteeProfiles = new Map<string, unknown>();
    let sequence = 0;

    const builder: Record<string, jest.Mock> = {};
    for (const name of ['insert', 'into', 'values', 'orIgnore']) {
      builder[name] = jest.fn(() => builder);
    }
    builder.execute = jest.fn(async () => {
      const roleName = builder.values.mock.calls.at(-1)![0].name as string;
      if (!roles.has(roleName)) {
        roles.set(roleName, { id: `role-${roleName}`, name: roleName });
      }
    });

    const manager = {
      createQueryBuilder: () => builder,
      findOneByOrFail: jest.fn(async (_entity: unknown, where: { name: string }) => {
        const role = roles.get(where.name);
        if (!role) throw new Error(`missing role ${where.name}`);
        return role;
      }),
      findOne: jest.fn(async (entity: unknown, options: { where: Record<string, string> }) => {
        if (entity === User) {
          return users.get(options.where.walletAddress) ?? null;
        }
        if (entity === MentorProfile) {
          return mentorProfiles.get(options.where.userId) ?? null;
        }
        if (entity === MenteeProfile) {
          return menteeProfiles.get(options.where.userId) ?? null;
        }
        return null;
      }),
      create: jest.fn((_entity: unknown, values: Record<string, any>) => ({
        ...values,
        roles: values.roles ?? [],
      })),
      save: jest.fn(async (value: Record<string, any>) => {
        if ('walletAddress' in value) {
          const stored = {
            id: value.id ?? `user-${++sequence}`,
            ...value,
            roles: value.roles ?? [],
          };
          users.set(stored.walletAddress, stored);
          return stored;
        }
        if ('bio' in value) {
          mentorProfiles.set(value.userId, value);
          return value;
        }
        if ('learningGoals' in value) {
          menteeProfiles.set(value.userId, value);
          return value;
        }
        return value;
      }),
    };

    return { manager, users, mentorProfiles, menteeProfiles };
  }

  const serviceFor = (manager: unknown) =>
    new SeedService({
      transaction: (work: (m: unknown) => unknown) => work(manager),
    } as never);

  it('creates three users, their roles and mentor/mentee profiles', async () => {
    const { manager, users, mentorProfiles, menteeProfiles } = fakeDemoManager();
    const result = await serviceFor(manager).seedDemoAccounts();

    expect(result).toEqual({
      usersCreated: 3,
      rolesLinked: 3,
      profilesCreated: 2,
    });
    expect(users.size).toBe(3);
    expect(mentorProfiles.size).toBe(1);
    expect(menteeProfiles.size).toBe(1);
    expect([...users.values()].map((user) => user.roles).flat()).toHaveLength(3);
  });

  it('is idempotent when run repeatedly', async () => {
    const { manager } = fakeDemoManager();
    const service = serviceFor(manager);

    await service.seedDemoAccounts();
    const second = await service.seedDemoAccounts();

    expect(second).toEqual({
      usersCreated: 0,
      rolesLinked: 0,
      profilesCreated: 0,
    });
  });
});
