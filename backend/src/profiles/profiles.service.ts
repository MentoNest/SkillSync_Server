import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import {
  AppBadRequestException,
  AppForbiddenException,
  AppNotFoundException,
} from '../common/exceptions/app.exceptions';
import {
  ADMIN_ROLE,
  MENTEE_ROLE,
  MENTOR_ROLE,
  Role,
} from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { CreateProfileDto, ProfileType } from './dto/create-profile.dto';
import { ProfilePatchDto } from './dto/update-profile.dto';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';

interface ProfileChange {
  field: string;
  oldValue: unknown;
  newValue: unknown;
}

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
        yearsOfExperience: dto.yearsOfExperience ?? null,
        currentRole: dto.currentRole ?? null,
        company: dto.company ?? null,
        languagesSpoken: dto.languagesSpoken ?? null,
        mentoringStyleDescription: dto.mentoringStyleDescription ?? null,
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

  async getMentor(userId: string): Promise<MentorProfile> {
    const profile = await this.dataSource.manager.findOne(MentorProfile, {
      where: { userId },
    });
    if (!profile) throw new NotFoundException('Mentor profile not found');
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

  /**
   * Partial `PATCH /user/profile/:type` update. Only the profile owner or an
   * admin may edit; matching the type requires the corresponding role (admins
   * bypass it). Changed fields are diffed for audit and bump the version.
   */
  async updateProfile(
    actor: AuthUser,
    profileType: ProfileType,
    dto: ProfilePatchDto,
    targetUserId?: string,
  ): Promise<MentorProfile | MenteeProfile> {
    const isAdmin = actor.roles.includes(ADMIN_ROLE);
    const userId = targetUserId ?? actor.id;

    if (userId !== actor.id && !isAdmin) {
      throw new AppForbiddenException('You can only update your own profile');
    }
    const requiredRole = profileType === 'mentor' ? MENTOR_ROLE : MENTEE_ROLE;
    if (!isAdmin && !actor.roles.includes(requiredRole)) {
      throw new AppForbiddenException(
        `Only users with the ${requiredRole} role can update a ${profileType} profile`,
      );
    }
    if (Object.entries(dto).every(([, value]) => value === undefined)) {
      throw new AppBadRequestException(
        'Provide at least one profile field to update',
      );
    }

    const { profile, changes } = await this.dataSource.transaction(
      async (manager) => {
        const profile =
          profileType === 'mentor'
            ? await manager.findOne(MentorProfile, { where: { userId } })
            : await manager.findOne(MenteeProfile, { where: { userId } });
        if (!profile) {
          throw new AppNotFoundException(
            `${capitalize(profileType)} profile not found`,
          );
        }

        const changes = diffProfile(profile, dto);
        if (changes.length > 0) {
          profile.version += 1;
          await manager.save(profile);
        }
        return { profile, changes };
      },
    );

    for (const change of changes) {
      await this.audit.record({
        action: `profile.${profileType}.updated`,
        actorId: actor.id,
        targetId: profile.id,
        metadata: {
          profileType,
          field: change.field,
          oldValue: change.oldValue,
          newValue: change.newValue,
        },
      });
    }

    return profile;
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

/**
 * Applies the provided fields onto the profile, returning only the fields whose
 * value actually changed (`old` vs `new`) so callers can audit and version them.
 * `hourlyRate` is normalized to the numeric string stored by the column.
 */
function diffProfile(
  profile: MentorProfile | MenteeProfile,
  dto: ProfilePatchDto,
): ProfileChange[] {
  const entity = profile as unknown as Record<string, unknown>;
  const incoming = dto as unknown as Record<string, unknown>;
  const changes: ProfileChange[] = [];

  for (const [field, value] of Object.entries(incoming)) {
    if (value === undefined) continue;
    const oldValue = entity[field];
    const newValue = field === 'hourlyRate' ? Number(value).toFixed(2) : value;
    if (isDeepStrictEqual(oldValue, newValue)) continue;
    entity[field] = newValue;
    changes.push({ field, oldValue, newValue });
  }

  return changes;
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
