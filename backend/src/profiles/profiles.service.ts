import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { MENTEE_ROLE, MENTOR_ROLE, Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { CreateProfileDto } from './dto/create-profile.dto';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';

@Injectable()
export class ProfilesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async create(
    userId: string,
    dto: CreateProfileDto,
  ): Promise<MentorProfile | MenteeProfile> {
    const profile = await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(User, {
        where: { id: userId },
        relations: { roles: true },
      });
      if (!user) throw new NotFoundException('User not found');

      const created =
        dto.profileType === 'mentor'
          ? await this.createMentor(manager, user, dto)
          : await this.createMentee(manager, user, dto);

      await this.grantRole(
        manager,
        user,
        dto.profileType === 'mentor' ? MENTOR_ROLE : MENTEE_ROLE,
      );
      return created;
    });

    await this.audit.record({
      action: 'profile.created',
      actorId: userId,
      targetId: profile.id,
      metadata: { profileType: dto.profileType },
    });
    return profile;
  }

  private async createMentor(
    manager: EntityManager,
    user: User,
    dto: CreateProfileDto,
  ): Promise<MentorProfile> {
    if (await manager.exists(MentorProfile, { where: { userId: user.id } })) {
      throw new ConflictException(
        'A mentor profile already exists for this user',
      );
    }
    return manager.save(
      manager.create(MentorProfile, {
        userId: user.id,
        bio: dto.bio,
        skills: dto.skills,
        hourlyRate: dto.hourlyRate!.toFixed(2),
        expertise: dto.expertise ?? null,
      }),
    );
  }

  private async createMentee(
    manager: EntityManager,
    user: User,
    dto: CreateProfileDto,
  ): Promise<MenteeProfile> {
    if (await manager.exists(MenteeProfile, { where: { userId: user.id } })) {
      throw new ConflictException(
        'A mentee profile already exists for this user',
      );
    }
    return manager.save(
      manager.create(MenteeProfile, {
        userId: user.id,
        learningGoals: dto.learningGoals,
        skillLevel: dto.skillLevel,
        interests: dto.interests,
        goals: dto.goals ?? [],
        preferredMentoringStyles: dto.preferredMentoringStyles ?? [],
        timeCommitmentHoursPerWeek: dto.timeCommitmentHoursPerWeek ?? null,
        professionalBackground: dto.professionalBackground ?? null,
        jobTitle: dto.jobTitle ?? null,
        industry: dto.industry ?? null,
        portfolioLinks: dto.portfolioLinks ?? [],
      }),
    );
  }

  /** Read/update/delete are restricted to users with the mentee role by the controller guard. */
  async getMentee(userId: string): Promise<MenteeProfile> {
    const profile = await this.dataSource.manager.findOne(MenteeProfile, {
      where: { userId },
    });
    if (!profile) throw new NotFoundException('Mentee profile not found');
    return profile;
  }

  async updateMentee(
    userId: string,
    dto: Partial<CreateProfileDto>,
  ): Promise<MenteeProfile> {
    const profile = await this.getMentee(userId);
    const editable = [
      'learningGoals',
      'goals',
      'skillLevel',
      'interests',
      'preferredMentoringStyles',
      'timeCommitmentHoursPerWeek',
      'professionalBackground',
      'jobTitle',
      'industry',
      'portfolioLinks',
    ] as const;
    for (const field of editable) {
      if (dto[field] !== undefined) {
        (profile as unknown as Record<string, unknown>)[field] = dto[field];
      }
    }
    const saved = await this.dataSource.manager.save(profile);
    await this.audit.record({
      action: 'profile.mentee.updated',
      actorId: userId,
      targetId: profile.id,
      metadata: {},
    });
    return saved;
  }

  async deleteMentee(userId: string): Promise<void> {
    const result = await this.dataSource.manager.delete(MenteeProfile, {
      userId,
    });
    if (!result.affected)
      throw new NotFoundException('Mentee profile not found');
    await this.audit.record({
      action: 'profile.mentee.deleted',
      actorId: userId,
      targetId: userId,
      metadata: {},
    });
  }

  private async grantRole(
    manager: EntityManager,
    user: User,
    roleName: string,
  ): Promise<void> {
    if (user.roles.some((role) => role.name === roleName)) return;
    const role =
      (await manager.findOne(Role, { where: { name: roleName } })) ??
      (await manager.save(
        manager.create(Role, { name: roleName, permissions: [] }),
      ));
    user.roles = [...user.roles, role];
    await manager.save(user);
  }
}
