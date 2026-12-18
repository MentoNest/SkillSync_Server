import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Not } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { PublicProfilesService } from '../profiles/public-profiles.service';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { User } from '../users/entities/user.entity';
import { UserStatus } from '../users/enums/user-status.enum';

const DAY_MS = 24 * 60 * 60 * 1000;

export function graceDays(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.DELETE_GRACE_DAYS);
  return Number.isFinite(value) && value > 0 ? value : 30;
}

export function restorableUntil(deletedAt: Date, days = graceDays()): Date {
  return new Date(deletedAt.getTime() + days * DAY_MS);
}

@Injectable()
export class AccountService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly publicProfiles: PublicProfilesService,
  ) {}

  /** Soft delete the user and cascade to their profiles. */
  async softDelete(userId: string): Promise<{ restorableUntil: Date }> {
    const deletedAt = new Date();
    await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, { where: { id: userId } });
      if (!user) throw new NotFoundException('User not found');
      await manager.update(User, { id: userId }, { status: UserStatus.Deleted });
      await manager.softDelete(User, { id: userId });
      await manager.softDelete(MentorProfile, { userId });
      await manager.softDelete(MenteeProfile, { userId });
    });
    await this.audit.record({ action: 'account.deleted', actorId: userId, targetId: userId });
    await this.publicProfiles.invalidate(userId);
    return { restorableUntil: restorableUntil(deletedAt) };
  }

  /** Restores within the grace period. Admins may restore regardless. */
  async restore(userId: string, actingAdminId?: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: userId },
        withDeleted: true,
      });
      if (!user || !user.deletedAt) {
        throw new NotFoundException('No deleted account found');
      }
      if (!actingAdminId && restorableUntil(user.deletedAt) < new Date()) {
        throw new ForbiddenException({
          message: 'The grace period for restoring this account has ended',
          code: 'grace_period_expired',
        });
      }
      await manager.restore(User, { id: userId });
      await manager.restore(MentorProfile, { userId });
      await manager.restore(MenteeProfile, { userId });
      await manager.update(User, { id: userId }, { status: UserStatus.Active });
    });
    await this.audit.record({
      action: 'account.restored',
      actorId: actingAdminId ?? userId,
      targetId: userId,
    });
    await this.publicProfiles.invalidate(userId);
  }

  /** Call from the login flow: soft-deleted accounts get a 403 with next steps. */
  assertCanLogin(user: Pick<User, 'deletedAt'>): void {
    if (!user.deletedAt) return;
    const until = restorableUntil(user.deletedAt);
    const withinGrace = until >= new Date();
    throw new ForbiddenException({
      message: withinGrace
        ? 'This account was deleted. Restore it with POST /user/account/restore before the grace period ends.'
        : 'This account was deleted and can no longer be restored.',
      code: 'account_deleted',
      restorableUntil: withinGrace ? until.toISOString() : null,
    });
  }

  listDeleted(): Promise<User[]> {
    return this.dataSource.getRepository(User).find({
      withDeleted: true,
      where: { deletedAt: Not(IsNull()) },
      order: { deletedAt: 'DESC' },
    });
  }

  /** Admin hard delete; only once the grace period has passed. */
  async permanentlyDelete(userId: string, adminId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: userId },
        withDeleted: true,
      });
      if (!user?.deletedAt) throw new NotFoundException('No deleted account found');
      if (restorableUntil(user.deletedAt) > new Date()) {
        throw new ForbiddenException({
          message: 'The grace period has not ended yet',
          code: 'grace_period_active',
        });
      }
      await this.hardDelete(manager, userId);
    });
    await this.audit.record({
      action: 'account.permanently_deleted',
      actorId: adminId,
      targetId: userId,
    });
  }

  /** For a scheduled job: purge every account past its grace period. */
  async purgeExpired(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - graceDays() * DAY_MS);
    return this.dataSource.transaction(async (manager) => {
      const expired = await manager
        .getRepository(User)
        .createQueryBuilder('user')
        .withDeleted()
        .select('user.id')
        .where('user.deletedAt IS NOT NULL AND user.deletedAt < :cutoff', { cutoff })
        .getMany();
      for (const user of expired) await this.hardDelete(manager, user.id);
      return expired.length;
    });
  }

  private async hardDelete(manager: EntityManager, userId: string) {
    await manager.delete(MentorProfile, { userId });
    await manager.delete(MenteeProfile, { userId });
    await manager.delete(User, { id: userId });
  }
}
