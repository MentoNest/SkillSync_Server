import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { UserStatus } from '../users/enums/user-status.enum';
import { User } from '../users/entities/user.entity';
import { PortfolioLink } from '../portfolio-links/entities/portfolio-link.entity';
import { PublicProfile, toPublicProfile } from './public-profile.mapper';

export const PUBLIC_PROFILE_TTL_SECONDS = 300;
export const publicProfileKey = (userId: string) => `profile:public:${userId}`;

@Injectable()
export class PublicProfilesService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly redis: RedisService,
    @Optional()
    @InjectRepository(PortfolioLink)
    private readonly links?: Repository<PortfolioLink>,
  ) {}

  async get(userId: string): Promise<PublicProfile> {
    const cached = await this.redis.get(publicProfileKey(userId));
    if (cached) return JSON.parse(cached) as PublicProfile;

    // Soft-deleted users are excluded by TypeORM's default filtering.
    const user = await this.users.findOne({
      where: { id: userId, status: UserStatus.Active },
      relations: { mentorProfile: true, menteeProfile: true },
    });
    const links =
      user && this.links
        ? await this.links.find({ where: { userId: user.id } })
        : [];
    const profile = user
      ? toPublicProfile(user, user.mentorProfile, user.menteeProfile, links)
      : null;
    if (!profile) throw new NotFoundException('Profile not found');

    await this.redis.set(
      publicProfileKey(userId),
      JSON.stringify(profile),
      PUBLIC_PROFILE_TTL_SECONDS,
    );
    return profile;
  }

  invalidate(userId: string): Promise<void> {
    return this.redis.del(publicProfileKey(userId));
  }
}
