import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type ProfileType = 'mentor' | 'mentee';
export type ProfileChangeReason = 'user_edit' | 'admin_edit' | 'system';

@Entity('profile_history')
@Check(
  'CHK_profile_history_type',
  `"profileType" IN ('mentor', 'mentee')`,
)
@Check(
  'CHK_profile_history_reason',
  `"changeReason" IN ('user_edit', 'admin_edit', 'system')`,
)
@Index('IDX_profile_history_user_changed', ['userId', 'changedAt'])
@Index('IDX_profile_history_profile', ['profileId'])
export class ProfileHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid' })
  profileId: string;

  @Column({ type: 'varchar', length: 10 })
  profileType: ProfileType;

  @Column({ type: 'varchar', length: 128 })
  fieldName: string;

  @Column({ type: 'jsonb' })
  oldValue: { value: unknown };

  @Column({ type: 'jsonb' })
  newValue: { value: unknown };

  @Column({ type: 'varchar', length: 64 })
  changedBy: string;

  @Column({ type: 'varchar', length: 16 })
  changeReason: ProfileChangeReason;

  @CreateDateColumn({ type: 'timestamptz', precision: 3 })
  changedAt: Date;
}
