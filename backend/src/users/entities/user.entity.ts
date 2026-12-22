import {
  IsEmail,
  IsEnum,
  IsLocale,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
} from 'class-validator';
import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinTable,
  ManyToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MenteeProfile } from '../../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../../profiles/entities/mentor-profile.entity';
import { UserStatus } from '../enums/user-status.enum';
import { defaultDisplayName } from '../username/display-name';
import { Role } from './role.entity';

@Entity('users')
@Index('IDX_users_wallet_status', ['walletAddress', 'status'])
@Index('IDX_users_role_status_created_at', ['role', 'status', 'createdAt'])
@Index('IDX_users_status_created_at', ['status', 'createdAt'])
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_users_wallet_address', { unique: true })
  @Column({ type: 'varchar', length: 56 })
  @Matches(/^G[A-Z2-7]{55}$/, { message: 'walletAddress must be a Stellar public key' })
  walletAddress: string;

  /** Optional, but unique when present (Postgres allows many NULLs). */
  @Column({ type: 'varchar', length: 255, nullable: true, unique: true })
  @IsOptional()
  @IsEmail()
  email: string | null;

  /** Stored lowercase; unique at the database level. Nullable for existing users. */
  @Column({ type: 'varchar', length: 30, nullable: true, unique: true })
  username: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  usernameChangedAt: Date | null;

  @Index('IDX_users_display_name')
  @Column({ type: 'varchar', length: 50, nullable: true })
  @IsOptional()
  @IsString()
  @Length(1, 50)
  displayName: string | null;

  @Index('IDX_users_status')
  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.Active })
  @IsEnum(UserStatus)
  status: UserStatus;

  /** Denormalized primary role used by discovery/filtering queries. */
  @Column({ type: 'varchar', length: 32, default: 'user' })
  role: string;

  @ManyToMany(() => Role, { eager: true })
  @JoinTable({ name: 'user_roles' })
  roles: Role[];

  @Column({ type: 'varchar', length: 2048, nullable: true })
  @IsOptional()
  @IsUrl()
  avatarUrl: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  @IsOptional()
  @IsUrl()
  avatarThumbnailUrl: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  @IsOptional()
  @IsUrl()
  avatarSmallUrl: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  @IsOptional()
  @IsUrl()
  avatarMediumUrl: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  @IsOptional()
  @IsString()
  timezone: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  @IsOptional()
  @IsLocale()
  locale: string | null;

  @OneToOne(() => MentorProfile, (profile) => profile.user)
  mentorProfile?: MentorProfile;

  @OneToOne(() => MenteeProfile, (profile) => profile.user)
  menteeProfile?: MenteeProfile;

  @Index('IDX_users_created_at')
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @Index('IDX_users_last_login_at')
  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @Index('IDX_users_deleted_at')
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  @BeforeInsert()
  setDefaultDisplayName(): void {
    if (!this.displayName) {
      this.displayName = defaultDisplayName(this.walletAddress);
    }
  }
}
