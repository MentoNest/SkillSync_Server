import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { User } from '../entities/user.entity';
import { UserStatus } from '../enums/user-status.enum';
import { SessionInvalidationService } from '../status/session-invalidation.service';
import { assertTransition } from '../status/status-transitions';
import { SuspensionNotificationService } from './notification.service';
import { SuspendUserDto } from './suspension.dto';
import { UserSuspension } from './user-suspension.entity';

const DAY_MS = 24 * 60 * 60 * 1000;

export function isExpired(suspension: UserSuspension, now = new Date()): boolean {
  return !!suspension.suspendedUntil && suspension.suspendedUntil <= now;
}

@Injectable()
export class SuspensionService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(UserSuspension)
    private readonly suspensions: Repository<UserSuspension>,
    private readonly audit: AuditService,
    private readonly sessions: SessionInvalidationService,
    private readonly notifications: SuspensionNotificationService,
  ) {}

  async suspend(userId: string, adminId: string, dto: SuspendUserDto) {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (await this.findActive(userId)) {
      throw new ConflictException('User is already suspended');
    }
    assertTransition(user.status, UserStatus.Suspended);

    const suspension = await this.suspensions.save(
      this.suspensions.create({
        userId,
        reason: dto.reason,
        suspendedBy: adminId,
        suspendedUntil:
          dto.durationDays != null
            ? new Date(Date.now() + dto.durationDays * DAY_MS)
            : null,
      }),
    );
    user.status = UserStatus.Suspended;
    await this.users.save(user);

    await this.sessions.invalidateAll(userId);
    await this.audit.record({
      action: 'user.suspended',
      actorId: adminId,
      targetId: userId,
      metadata: {
        reason: dto.reason,
        until: suspension.suspendedUntil?.toISOString() ?? null,
      },
    });
    await this.notifications.sendSuspensionEmail(userId, suspension);
    return suspension;
  }

  async unsuspend(userId: string, adminId: string) {
    const active = await this.findActive(userId);
    if (!active) throw new NotFoundException('User has no active suspension');
    await this.lift(active, adminId);
    await this.audit.record({
      action: 'user.unsuspended',
      actorId: adminId,
      targetId: userId,
    });
    return active;
  }

  /**
   * Call from the login flow. Throws 403 with the reason and end date while a
   * suspension is in force, and lifts it automatically once it has expired.
   */
  async assertLoginAllowed(userId: string, now = new Date()): Promise<void> {
    const active = await this.findActive(userId);
    if (!active) return;

    if (isExpired(active, now)) {
      await this.lift(active, null);
      await this.audit.record({
        action: 'user.suspension_expired',
        targetId: userId,
      });
      return;
    }
    throw new ForbiddenException({
      message: 'Your account is suspended',
      code: 'account_suspended',
      reason: active.reason,
      suspendedUntil: active.suspendedUntil?.toISOString() ?? null,
    });
  }

  /** Admin dashboard: suspensions currently in force. */
  async listCurrentlySuspended(now = new Date()) {
    const open = await this.suspensions.find({
      where: { liftedAt: IsNull() },
      order: { suspendedAt: 'DESC' },
    });
    return open.filter((suspension) => !isExpired(suspension, now));
  }

  private findActive(userId: string) {
    return this.suspensions.findOne({ where: { userId, liftedAt: IsNull() } });
  }

  private async lift(suspension: UserSuspension, adminId: string | null) {
    suspension.liftedAt = new Date();
    suspension.liftedBy = adminId;
    await this.suspensions.save(suspension);
    await this.users.update(
      { id: suspension.userId, status: UserStatus.Suspended },
      { status: UserStatus.Active },
    );
  }
}
