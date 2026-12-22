import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { isDeepStrictEqual } from 'node:util';
import {
  DataSource,
  EntityManager,
  EntitySubscriberInterface,
  EventSubscriber,
  InsertEvent,
  UpdateEvent,
} from 'typeorm';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfileHistory, ProfileType } from './entities/profile-history.entity';
import { ProfileHistoryContext } from './profile-history-context';

type ProfileEntity = MentorProfile | MenteeProfile;
type ProfileValues = Record<string, unknown>;

const NON_PROFILE_FIELDS = new Set([
  'id',
  'userId',
  'version',
  'createdAt',
  'updatedAt',
  'deletedAt',
]);
const SENSITIVE_FIELD = /password|secret|token|credential|verificationnotes/i;
const REDACTED = '[REDACTED]';

@EventSubscriber()
@Injectable()
export class ProfileHistorySubscriber
  implements EntitySubscriberInterface<ProfileEntity>, OnModuleInit
{
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly historyContext: ProfileHistoryContext,
  ) {}

  onModuleInit(): void {
    if (!this.dataSource.subscribers.includes(this)) {
      this.dataSource.subscribers.push(this);
    }
  }

  async afterInsert(event: InsertEvent<ProfileEntity>): Promise<void> {
    const profileType = getProfileType(event.metadata.target);
    if (!profileType) return;

    const profile = valuesOf(event.entity);
    if (!profile) {
      throw new Error('Cannot audit a profile insert without its entity');
    }

    const userId = profile.userId;
    const profileId = profile.id;
    if (typeof userId !== 'string' || typeof profileId !== 'string') {
      throw new Error('Cannot audit a profile insert without its identifiers');
    }

    const entries = this.createEntries(
      event.metadata.columns.map((column) => column.propertyName),
      profile,
      undefined,
      userId,
      profileId,
      profileType,
    );
    if (entries.length) await event.manager.insert(ProfileHistory, entries);
  }

  async beforeUpdate(event: UpdateEvent<ProfileEntity>): Promise<void> {
    const profileType = getProfileType(event.metadata.target);
    if (!profileType) return;

    const updated = valuesOf(event.entity);
    if (!updated) {
      throw new Error('Cannot audit a profile update without its entity');
    }

    const profileId = updated.id ?? event.databaseEntity?.id;
    if (typeof profileId !== 'string') {
      throw new Error('Cannot audit a profile update without its profile ID');
    }

    const databaseEntity =
      valuesOf(event.databaseEntity) ??
      (await this.loadProfile(event.manager, profileType, profileId));
    if (!databaseEntity) {
      throw new Error(`Cannot load the existing ${profileType} profile`);
    }

    const userId = databaseEntity.userId ?? updated.userId;
    if (typeof userId !== 'string') {
      throw new Error('Cannot audit a profile update without its user ID');
    }

    const entries = this.createEntries(
      event.metadata.columns.map((column) => column.propertyName),
      updated,
      databaseEntity,
      userId,
      profileId,
      profileType,
    );
    if (entries.length) await event.manager.insert(ProfileHistory, entries);
  }

  private async loadProfile(
    manager: EntityManager,
    profileType: ProfileType,
    profileId: string,
  ): Promise<ProfileValues | undefined> {
    if (profileType === 'mentor') {
      return valuesOf(
        await manager.findOne(MentorProfile, { where: { id: profileId } }),
      );
    }
    return valuesOf(
      await manager.findOne(MenteeProfile, { where: { id: profileId } }),
    );
  }

  private createEntries(
    columnNames: string[],
    updated: ProfileValues,
    previous: ProfileValues | undefined,
    userId: string,
    profileId: string,
    profileType: ProfileType,
  ): Partial<ProfileHistory>[] {
    const actor = this.historyContext.current();
    const entries: Partial<ProfileHistory>[] = [];

    for (const fieldName of columnNames) {
      if (
        NON_PROFILE_FIELDS.has(fieldName) ||
        !Object.prototype.hasOwnProperty.call(updated, fieldName)
      ) {
        continue;
      }

      const newValue = updated[fieldName];
      if (newValue === undefined) continue;

      const oldValue = previous?.[fieldName] ?? null;
      if (previous && isDeepStrictEqual(oldValue, newValue)) continue;

      const redact = SENSITIVE_FIELD.test(fieldName);
      entries.push({
        userId,
        profileId,
        profileType,
        fieldName,
        oldValue: jsonValue(redact ? REDACTED : oldValue),
        newValue: jsonValue(redact ? REDACTED : newValue),
        changedBy: actor.changedBy,
        changeReason: actor.changeReason,
      });
    }

    return entries;
  }
}

function getProfileType(target: unknown): ProfileType | undefined {
  if (target === MentorProfile) return 'mentor';
  if (target === MenteeProfile) return 'mentee';
  return undefined;
}

function valuesOf(
  entity: object | null | undefined,
): ProfileValues | undefined {
  return entity ? { ...entity } : undefined;
}

function jsonValue(value: unknown): { value: unknown } {
  return JSON.parse(JSON.stringify({ value })) as { value: unknown };
}
