import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import { UserStatus } from '../users/enums/user-status.enum';
import { User } from '../users/entities/user.entity';
import { PortfolioLink } from '../portfolio-links/entities/portfolio-link.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { PublicProfile, toPublicProfile } from './public-profile.mapper';

export const PUBLIC_PROFILE_TTL_SECONDS = 300;
export const publicProfileKey = (userId: string) => `profile:public:${userId}`;

interface CachedPublicProfileSource {
  user: Pick<User, 'id' | 'displayName' | 'timezone' | 'createdAt'> & { createdAt: string | Date };
  mentor: MentorProfile | null;
  mentee: MenteeProfile | null;
  links: PortfolioLink[];
}

@Injectable()
export class PublicProfilesService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly redis: RedisService,
    @Optional()
    @InjectRepository(PortfolioLink)
    private readonly links?: Repository<PortfolioLink>,
  ) {}

  async get(userId: string, acceptTimezone?: string): Promise<PublicProfile> {
    const cacheKey = publicProfileKey(userId);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      const source = JSON.parse(cached) as CachedPublicProfileSource;
      const profile = toPublicProfile(
        { ...source.user, createdAt: new Date(source.user.createdAt) } as User,
        source.mentor,
        source.mentee,
        source.links,
        acceptTimezone,
      );
      if (!profile) throw new NotFoundException('Profile not found');
      return profile;
    }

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
      ? toPublicProfile(user, user.mentorProfile, user.menteeProfile, links, acceptTimezone)
      : null;
    if (!profile || !user) throw new NotFoundException('Profile not found');

    const source: CachedPublicProfileSource = {
      user: {
        id: user.id,
        displayName: user.displayName,
        timezone: user.timezone,
        createdAt: user.createdAt.toISOString(),
      } as CachedPublicProfileSource['user'],
      mentor: user.mentorProfile ?? null,
      mentee: user.menteeProfile ?? null,
      links,
    };
    await this.redis.set(cacheKey, JSON.stringify(source), PUBLIC_PROFILE_TTL_SECONDS);
    return profile;
  }

  invalidate(userId: string): Promise<void> {
    return this.redis.del(publicProfileKey(userId));
  }
}
