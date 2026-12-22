import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  In,
  LessThan,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { PaginationService } from '../common/pagination/pagination.service';
import { PaginatedResponse } from '../common/pagination/pagination.types';
import { featuredConfig, featuredCutoff } from './featured-config';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';

export interface FeaturedMentorCard {
  id: string;
  userId: string;
  bio: string;
  skills: string[];
  featured: true;
  badge: 'Featured';
  featuredOrder: number | null;
}

export function toFeaturedCard(mentor: MentorProfile): FeaturedMentorCard {
  return {
    id: mentor.id,
    userId: mentor.userId,
    bio: mentor.bio,
    skills: mentor.skills ?? [],
    featured: true,
    badge: 'Featured',
    featuredOrder: mentor.featuredOrder,
  };
}

/** Search helper: featured (and unexpired) mentors sort ahead of the rest. */
export function prioritizeFeatured<T extends object>(
  qb: SelectQueryBuilder<T>,
  alias: string,
  now = new Date(),
): SelectQueryBuilder<T> {
  return qb
    .addSelect(
      `CASE WHEN ${alias}.isFeatured = true AND ${alias}.featuredAt >= :featuredCutoff THEN 0 ELSE 1 END`,
      'featured_rank',
    )
    .setParameter('featuredCutoff', featuredCutoff(now))
    .addOrderBy('featured_rank', 'ASC')
    .addOrderBy(`${alias}.featuredOrder`, 'ASC', 'NULLS LAST');
}

@Injectable()
export class FeaturedMentorsService {
  constructor(
    @InjectRepository(MentorProfile)
    private readonly mentors: Repository<MentorProfile>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly pagination: PaginationService,
    private readonly audit: AuditService,
  ) {}

  async feature(mentorId: string, adminId: string, order?: number) {
    const saved = await this.dataSource.transaction(async (manager) => {
      const mentor = await manager.findOne(MentorProfile, { where: { id: mentorId } });
      if (!mentor) throw new NotFoundException('Mentor not found');

      const cutoff = featuredCutoff();
      const active = await manager
        .createQueryBuilder(MentorProfile, 'mentor')
        .where('mentor.isFeatured = true AND mentor.featuredAt >= :cutoff', { cutoff })
        .getMany();

      if (active.some((entry) => entry.id === mentorId)) {
        throw new ConflictException('Mentor is already featured');
      }
      const { max } = featuredConfig();
      if (active.length >= max) {
        throw new ConflictException({
          message: `At most ${max} mentors can be featured at once`,
          code: 'featured_limit_reached',
        });
      }

      mentor.isFeatured = true;
      mentor.featuredAt = new Date();
      mentor.featuredOrder =
        order ?? active.reduce((highest, entry) => Math.max(highest, entry.featuredOrder ?? 0), 0) + 1;
      return manager.save(mentor);
    });

    await this.audit.record({
      action: 'mentor.featured',
      actorId: adminId,
      targetId: mentorId,
      metadata: { order: saved.featuredOrder },
    });
    return saved;
  }

  async unfeature(mentorId: string, adminId: string) {
    const mentor = await this.mentors.findOne({ where: { id: mentorId } });
    if (!mentor) throw new NotFoundException('Mentor not found');
    if (!mentor.isFeatured) throw new ConflictException('Mentor is not featured');

    mentor.isFeatured = false;
    mentor.featuredAt = null;
    mentor.featuredOrder = null;
    const saved = await this.mentors.save(mentor);
    await this.audit.record({
      action: 'mentor.unfeatured',
      actorId: adminId,
      targetId: mentorId,
    });
    return saved;
  }

  /** Public list: unexpired featured mentors, manual order first. */
  async listFeatured(page?: number, limit?: number): Promise<PaginatedResponse<FeaturedMentorCard>> {
    const qb = this.mentors
      .createQueryBuilder('mentor')
      .where('mentor.isFeatured = true AND mentor.featuredAt >= :cutoff', {
        cutoff: featuredCutoff(),
      })
      .orderBy('mentor.featuredOrder', 'ASC', 'NULLS LAST')
      .addOrderBy('mentor.featuredAt', 'DESC');

    const result = await this.pagination.paginate(qb, page, limit);
    return { ...result, data: result.data.map(toFeaturedCard) };
  }

  /** Re-numbers the featured list to match `orderedIds` (1..n). */
  async reorder(orderedIds: string[], adminId: string) {
    const updated = await this.dataSource.transaction(async (manager) => {
      const mentors = await manager.find(MentorProfile, {
        where: { id: In(orderedIds), isFeatured: true },
      });
      if (mentors.length !== orderedIds.length) {
        throw new NotFoundException('Every id must belong to a featured mentor');
      }
      const byId = new Map(mentors.map((mentor) => [mentor.id, mentor]));
      const ordered = orderedIds.map((id, index) => {
        const mentor = byId.get(id)!;
        mentor.featuredOrder = index + 1;
        return mentor;
      });
      return manager.save(ordered);
    });
    await this.audit.record({
      action: 'mentor.featured_reordered',
      actorId: adminId,
      metadata: { order: orderedIds },
    });
    return updated.map(toFeaturedCard);
  }

  /** Body of the expiry job: clears featuring older than the configured duration. */
  async expireStale(now = new Date()): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const stale = await manager.find(MentorProfile, {
        where: {
          isFeatured: true,
          featuredAt: LessThan(featuredCutoff(now)),
        },
        lock: { mode: 'pessimistic_write' },
      });
      for (const mentor of stale) {
        mentor.isFeatured = false;
        mentor.featuredAt = null;
        mentor.featuredOrder = null;
      }
      if (stale.length) await manager.save(stale);
      return stale.length;
    });
  }
}
