import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ADMIN_ROLE, Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { resolveSeedConfig } from './seed.config';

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
      return;
    }
    const created = await this.seedAdmin(config.adminWallet);
    this.logger.log(
      created ? 'Admin seeded successfully' : 'Admin already exists',
    );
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
