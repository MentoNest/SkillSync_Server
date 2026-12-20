import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import {
  ADMIN_ROLE,
  Role,
} from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { UserStatus } from '../users/enums/user-status.enum';
import { DEMO_ACCOUNTS } from './demo-accounts';
import { resolveSeedConfig } from './seed.config';

export interface DemoSeedResult {
  usersCreated: number;
  rolesLinked: number;
  profilesCreated: number;
}

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** Runs during bootstrap, i.e. before the HTTP server starts listening. */
  async onApplicationBootstrap(): Promise<void> {
    const config = resolveSeedConfig(process.env);
    if (!config.enabled) {
      this.logger.log('Seeding disabled via DISABLE_SEED');
      return;
    }
    if (!config.adminWallet) {
      this.logger.warn('DEFAULT_ADMIN_WALLET is not set, skipping admin seed');
    } else {
      const created = await this.seedAdmin(config.adminWallet);
      this.logger.log(
        created ? 'Admin seeded successfully' : 'Admin already exists',
      );
    }

    if (config.demoAccounts) {
      const result = await this.seedDemoAccounts();
      this.logger.log(
        `Demo accounts ready (users created: ${result.usersCreated}, profiles created: ${result.profilesCreated})`,
      );
    }
  }

  /** Idempotent. Seeds an admin, a verified mentor and a mentee. */
  async seedDemoAccounts(): Promise<DemoSeedResult> {
    const summary: DemoSeedResult = {
      usersCreated: 0,
      rolesLinked: 0,
      profilesCreated: 0,
    };

    return this.dataSource.transaction(async (manager) => {
      for (const account of DEMO_ACCOUNTS) {
        const roles: Role[] = [];
        for (const roleName of account.roles) {
          await manager
            .createQueryBuilder()
            .insert()
            .into(Role)
            .values({
              name: roleName,
              permissions: roleName === ADMIN_ROLE ? ['*'] : [],
            })
            .orIgnore()
            .execute();
          roles.push(await manager.findOneByOrFail(Role, { name: roleName }));
        }

        let user = await manager.findOne(User, {
          where: { walletAddress: account.walletAddress },
          relations: { roles: true },
        });
        if (!user) {
          user = await manager.save(
            manager.create(User, {
              walletAddress: account.walletAddress,
              email: account.email,
              username: account.username,
              displayName: account.displayName,
              status: UserStatus.Active,
              timezone: 'UTC',
              locale: 'en',
            }),
          );
          summary.usersCreated += 1;
        }

        const currentRoles = user.roles ?? [];
        const missingRoles = roles.filter(
          (role) => !currentRoles.some((existing) => existing.id === role.id),
        );
        let userChanged = false;
        if (missingRoles.length > 0) {
          user.roles = [...currentRoles, ...missingRoles];
          summary.rolesLinked += missingRoles.length;
          userChanged = true;
        }
        if (!user.email) {
          user.email = account.email;
          userChanged = true;
        }
        if (!user.username) {
          user.username = account.username;
          userChanged = true;
        }
        if (!user.displayName) {
          user.displayName = account.displayName;
          userChanged = true;
        }
        if (!user.timezone) {
          user.timezone = 'UTC';
          userChanged = true;
        }
        if (!user.locale) {
          user.locale = 'en';
          userChanged = true;
        }
        if (userChanged) {
          user = await manager.save(user);
        }

        if (account.mentorProfile) {
          const existing = await manager.findOne(MentorProfile, {
            where: { userId: user.id },
            withDeleted: true,
          });
          if (!existing) {
            await manager.save(
              manager.create(MentorProfile, {
                userId: user.id,
                ...account.mentorProfile,
              }),
            );
            summary.profilesCreated += 1;
          }
        }

        if (account.menteeProfile) {
          const existing = await manager.findOne(MenteeProfile, {
            where: { userId: user.id },
            withDeleted: true,
          });
          if (!existing) {
            await manager.save(
              manager.create(MenteeProfile, {
                userId: user.id,
                ...account.menteeProfile,
              }),
            );
            summary.profilesCreated += 1;
          }
        }
      }

      return summary;
    });
  }

  /** Idempotent. Returns true when the admin user or its role link was created. */
  async seedAdmin(walletAddress: string): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      await manager
        .createQueryBuilder()
        .insert()
        .into(Role)
        .values({ name: ADMIN_ROLE, permissions: ['*'] })
        .orIgnore()
        .execute();
      const role = await manager.findOneByOrFail(Role, { name: ADMIN_ROLE });

      await manager
        .createQueryBuilder()
        .insert()
        .into(User)
        .values({ walletAddress })
        .orIgnore()
        .execute();
      const user = await manager.findOneOrFail(User, {
        where: { walletAddress },
        relations: { roles: true },
      });

      if (user.roles.some((existing) => existing.id === role.id)) {
        return false;
      }
      user.roles = [...user.roles, role];
      await manager.save(user);
      return true;
    });
  }
}
