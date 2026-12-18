import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../../redis/redis.service';
import { MenteeProfile } from '../entities/mentee-profile.entity';
import { MentorProfile } from '../entities/mentor-profile.entity';
import {
  calculateCompleteness,
  CompletenessResult,
  ProfileType,
} from './completeness.calculator';

export const COMPLETENESS_CACHE_TTL_SECONDS = 5 * 60;
export const completenessKey = (userId: string, type: ProfileType) =>
  `profile:completeness:${userId}:${type}`;

@Injectable()
export class ProfileCompletenessService {
  constructor(
    @InjectRepository(MentorProfile)
    private readonly mentors: Repository<MentorProfile>,
    @InjectRepository(MenteeProfile)
    private readonly mentees: Repository<MenteeProfile>,
    private readonly redis: RedisService,
  ) {}

  /**
   * Computed on demand (never stored on the profile) and cached for 5 minutes.
   * Without `type`, a mentor profile wins when the user has both.
   */
  async forUser(userId: string, type?: ProfileType): Promise<CompletenessResult> {
    const resolved = type ?? (await this.defaultType(userId));
    const key = completenessKey(userId, resolved);
    const cached = await this.redis.get(key);
    if (cached) return JSON.parse(cached) as CompletenessResult;

    const profile =
      resolved === 'mentor'
        ? await this.mentors.findOne({ where: { userId } })
        : await this.mentees.findOne({ where: { userId } });
    if (!profile) throw new NotFoundException(`No ${resolved} profile found`);

    const result = calculateCompleteness(
      resolved,
      profile as unknown as Record<string, unknown>,
    );
    await this.redis.set(key, JSON.stringify(result), COMPLETENESS_CACHE_TTL_SECONDS);
    return result;
  }

  /** Admin: paginated scores for every profile of one type. */
  async listForAdmin(type: ProfileType, page: number, limit: number) {
    const options = {
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'ASC' as const },
    };
    const [rows, total] =
      type === 'mentor'
        ? await this.mentors.findAndCount(options)
        : await this.mentees.findAndCount(options);

    return {
      data: rows.map((row) => ({
        userId: row.userId,
        ...calculateCompleteness(type, row as unknown as Record<string, unknown>),
      })),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private async defaultType(userId: string): Promise<ProfileType> {
    if (await this.mentors.exists({ where: { userId } })) return 'mentor';
    if (await this.mentees.exists({ where: { userId } })) return 'mentee';
    throw new NotFoundException('No profile found');
  }
}
