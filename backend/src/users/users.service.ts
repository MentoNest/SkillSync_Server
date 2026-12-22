import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UserResponseDto } from './dto/user-response.dto';
import { User } from './entities/user.entity';
import { UserStatus, defaultStatusForNewUser } from './enums/user-status.enum';

export interface DeletedUser {
  id: string;
  status: UserStatus;
  deletedAt: Date;
}

/**
 * Business logic and persistence for user accounts. Exported from
 * `UsersModule` so Auth, Sessions and other modules can reuse it.
 */
@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly audit: AuditService,
  ) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id } });
  }

  async findByIdOrFail(id: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  findByWallet(walletAddress: string): Promise<User | null> {
    return this.users.findOne({ where: { walletAddress } });
  }

  /** Creates an account; callers (auth, seed) own wallet/role assignment. */
  async create(dto: CreateUserDto): Promise<User> {
    return this.users.save(
      this.users.create({
        walletAddress: dto.walletAddress,
        email: dto.email ?? null,
        displayName: dto.displayName ?? null,
        username: dto.username ? dto.username.toLowerCase() : null,
        avatarUrl: dto.avatarUrl ?? null,
        timezone: dto.timezone ?? null,
        locale: dto.locale ?? null,
        status: defaultStatusForNewUser(),
      }),
    );
  }

  /** Read the caller's own profile. */
  async getProfile(id: string): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.findByIdOrFail(id));
  }

  /** Update the caller's own profile, recording the changed fields for audit. */
  async updateProfile(
    id: string,
    dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    const user = await this.findByIdOrFail(id);
    const target = user as unknown as Record<string, unknown>;
    const changes: Record<string, { from: unknown; to: unknown }> = {};

    for (const [field, value] of Object.entries(dto)) {
      if (value === undefined || target[field] === value) continue;
      changes[field] = { from: target[field], to: value };
      target[field] = value;
    }

    if (Object.keys(changes).length === 0) return UserResponseDto.from(user);

    const saved = await this.users.save(user);
    await this.audit.record({
      action: 'user.profile_updated',
      actorId: id,
      targetId: id,
      metadata: { changes },
    });
    return UserResponseDto.from(saved);
  }

  /** Soft delete the caller's own account (recoverable within the grace period). */
  async softDelete(id: string): Promise<DeletedUser> {
    const user = await this.findByIdOrFail(id);
    user.status = UserStatus.Deleted;
    await this.users.save(user);
    await this.users.softDelete({ id });
    await this.audit.record({
      action: 'user.deleted',
      actorId: id,
      targetId: id,
    });
    return { id, status: UserStatus.Deleted, deletedAt: new Date() };
  }
}
