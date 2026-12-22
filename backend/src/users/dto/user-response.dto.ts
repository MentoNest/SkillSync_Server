import { User } from '../entities/user.entity';
import { UserStatus } from '../enums/user-status.enum';

/** Public representation of a user account; never exposes secrets. */
export class UserResponseDto {
  id: string;
  walletAddress: string;
  email: string | null;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  avatarThumbnailUrl: string | null;
  avatarSmallUrl: string | null;
  avatarMediumUrl: string | null;
  timezone: string | null;
  locale: string | null;
  status: UserStatus;
  role: string;
  roles: string[];
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt: Date | null;

  static from(user: User): UserResponseDto {
    return {
      id: user.id,
      walletAddress: user.walletAddress,
      email: user.email,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      avatarThumbnailUrl: user.avatarThumbnailUrl ?? null,
      avatarSmallUrl: user.avatarSmallUrl ?? null,
      avatarMediumUrl: user.avatarMediumUrl ?? null,
      timezone: user.timezone,
      locale: user.locale,
      status: user.status,
      role: user.role,
      roles: (user.roles ?? []).map((role) => role.name),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      lastLoginAt: user.lastLoginAt,
    };
  }
}
