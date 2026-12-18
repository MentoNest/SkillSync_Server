import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { SearchUsersDto } from './dto/search-users.dto';
import { UserStatus } from './enums/user-status.enum';
import { User } from './entities/user.entity';

export const SEARCH_CACHE_TTL_SECONDS = 60;

export interface UserSearchResult {
  data: Record<string, unknown>[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

/** Escapes LIKE wildcards so user input is matched literally. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function searchCacheKey(dto: SearchUsersDto): string {
  const digest = createHash('sha1').update(JSON.stringify(dto)).digest('hex');
  return `users:search:${digest}`;
}

const SORT_COLUMNS = {
  name: 'user.displayName',
  createdAt: 'user.createdAt',
  rating: 'mentor.averageRating',
} as const;

@Injectable()
export class UsersSearchService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly redis: RedisService,
  ) {}

  async search(dto: SearchUsersDto, isAdmin = false): Promise<UserSearchResult> {
    const mentorScoped = dto.role === 'mentor' || !!dto.skill;
    if (dto.sortBy === 'rating' && !mentorScoped) {
      throw new BadRequestException(
        'sortBy=rating is only available for mentors (use role=mentor or skill)',
      );
    }

    // Admin views include private fields, so they are never shared via cache.
    const key = searchCacheKey(dto);
    if (!isAdmin) {
      const cached = await this.redis.get(key);
      if (cached) return JSON.parse(cached) as UserSearchResult;
    }

    const qb = this.users
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.roles', 'role')
      .leftJoinAndSelect('user.mentorProfile', 'mentor')
      .where('user.status = :status', { status: UserStatus.Active });

    if (dto.role) {
      qb.innerJoin('user.roles', 'roleFilter', 'roleFilter.name = :role', {
        role: dto.role,
      });
    }
    if (dto.search) {
      qb.andWhere('user.displayName ILIKE :search', {
        search: `%${escapeLike(dto.search)}%`,
      });
    }
    if (dto.skill) {
      qb.innerJoin('user.mentorProfile', 'mentorSkill').andWhere(
        `lower(:skill) = ANY(string_to_array(lower(mentorSkill.skills), ','))`,
        { skill: dto.skill },
      );
    }

    if (dto.verifiedFirst) {
      qb.orderBy('mentor.isVerified', 'DESC', 'NULLS LAST');
      qb.addOrderBy(SORT_COLUMNS[dto.sortBy], dto.sortOrder === 'asc' ? 'ASC' : 'DESC');
    } else {
      qb.orderBy(SORT_COLUMNS[dto.sortBy], dto.sortOrder === 'asc' ? 'ASC' : 'DESC');
    }
    qb.skip((dto.page - 1) * dto.limit).take(dto.limit);

    const [rows, total] = await qb.getManyAndCount();
    const result: UserSearchResult = {
      data: rows.map((user) => this.toView(user, isAdmin)),
      meta: {
        total,
        page: dto.page,
        limit: dto.limit,
        totalPages: Math.ceil(total / dto.limit),
      },
    };

    if (!isAdmin) {
      await this.redis.set(key, JSON.stringify(result), SEARCH_CACHE_TTL_SECONDS);
    }
    return result;
  }

  private toView(user: User, isAdmin: boolean): Record<string, unknown> {
    const mentor = user.mentorProfile;
    return {
      id: user.id,
      displayName: user.displayName,
      roles: user.roles.map((role) => role.name),
      createdAt: user.createdAt,
      ...(mentor && {
        mentor: {
          avatarUrl: mentor.avatarUrl,
          skills: mentor.skills ?? [],
          hourlyRate: Number(mentor.hourlyRate),
          averageRating: Number(mentor.averageRating),
          isVerified: mentor.isVerified,
        },
      }),
      // Contact details only for admins.
      ...(isAdmin && { email: user.email, walletAddress: user.walletAddress }),
    };
  }
}
