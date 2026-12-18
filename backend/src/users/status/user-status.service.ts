import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { User } from '../entities/user.entity';
import { UserStatus } from '../enums/user-status.enum';
import { SessionInvalidationService } from './session-invalidation.service';
import { assertTransition } from './status-transitions';

@Injectable()
export class UserStatusService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
    private readonly sessions: SessionInvalidationService,
  ) {}

  async changeStatus(userId: string, next: UserStatus, adminId: string): Promise<User> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    assertTransition(user.status, next);
    const previous = user.status;
    user.status = next;
    const saved = await this.users.save(user);

    // Leaving `active` ends every existing session.
    if (next !== UserStatus.Active) {
      await this.sessions.invalidateAll(userId);
    }
    await this.audit.record({
      action: 'user.status_changed',
      actorId: adminId,
      targetId: userId,
      metadata: { from: previous, to: next },
    });
    return saved;
  }
}
