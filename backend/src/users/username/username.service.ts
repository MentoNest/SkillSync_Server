import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { User } from '../entities/user.entity';
import {
  cooldownDays,
  normalizeUsername,
  validateUsername,
} from './username.rules';

const DAY_MS = 24 * 60 * 60 * 1000;
const UNIQUE_VIOLATION = '23505';

@Injectable()
export class UsernameService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  async isAvailable(username: string): Promise<{ username: string; available: boolean; reason?: string }> {
    const problem = validateUsername(username);
    if (problem) return { username, available: false, reason: problem };
    const taken = await this.users.exists({
      where: { username: normalizeUsername(username) },
    });
    return {
      username,
      available: !taken,
      ...(taken && { reason: 'Username is already taken' }),
    };
  }

  async change(userId: string, requested: string, now = new Date()) {
    const problem = validateUsername(requested);
    if (problem) throw new BadRequestException(problem);

    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const username = normalizeUsername(requested);
    if (user.username === username) {
      throw new BadRequestException('That is already your username');
    }

    // The first username is free; later changes wait out the cooldown.
    if (user.username && user.usernameChangedAt) {
      const nextChangeAt = new Date(
        user.usernameChangedAt.getTime() + cooldownDays() * DAY_MS,
      );
      if (nextChangeAt > now) {
        throw new ForbiddenException({
          message: 'Username was changed recently',
          code: 'username_cooldown',
          nextChangeAt: nextChangeAt.toISOString(),
        });
      }
    }

    const previous = user.username;
    user.username = username;
    user.usernameChangedAt = now;
    try {
      await this.users.save(user);
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new ConflictException('Username is already taken');
      }
      throw error;
    }

    await this.audit.record({
      action: 'user.username_changed',
      actorId: userId,
      targetId: userId,
      metadata: { from: previous, to: username },
    });
    return { username, usernameChangedAt: now.toISOString() };
  }

  /** Resolves `/profiles/:identifier` where identifier is a user id or a username. */
  async resolveUserId(identifier: string): Promise<string> {
    if (UUID.test(identifier)) return identifier;
    const user = await this.users.findOne({
      where: { username: normalizeUsername(identifier) },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('Profile not found');
    return user.id;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
