import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export interface AvailabilitySlot {
  dayOfWeek: number;
  start: string;
  end: string;
}

export enum VerificationMethod {
  Email = 'email',
  Id = 'id',
  Credential = 'credential',
}

@Entity('mentor_profiles')
@Index('IDX_mentor_profiles_featured', ['isFeatured', 'featuredOrder'])
@Index('IDX_mentor_profiles_verified_rating', ['isVerified', 'averageRating'])
export class MentorProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.mentorProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  avatarUrl: string | null;

  @Column({ type: 'text', default: '' })
  bio: string;

  @Column({ type: 'simple-array', nullable: true })
  skills: string[] | null;

  @Column({ type: 'simple-array', nullable: true })
  expertise: string[] | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 })
  hourlyRate: string;

  @Column({ type: 'numeric', precision: 3, scale: 2, default: 0 })
  averageRating: string;

  @Column({ type: 'int', default: 0 })
  totalSessions: number;

  @Index()
  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  verifiedBy: string | null;

  /** Internal only; never exposed publicly. */
  @Column({ type: 'text', nullable: true })
  verificationNotes: string | null;

  @Column({ type: 'simple-array', nullable: true })
  verificationMethods: VerificationMethod[] | null;

  @Column({ type: 'jsonb', nullable: true })
  availabilitySlots: AvailabilitySlot[] | null;

  @Column({ type: 'simple-array', nullable: true })
  portfolioLinks: string[] | null;

  @Column({ type: 'text', nullable: true })
  education: string | null;

  @Column({ type: 'simple-array', nullable: true })
  certifications: string[] | null;

  @Column({ type: 'boolean', default: false })
  isFeatured: boolean;

  /** Featuring expires `FEATURED_DURATION_DAYS` (default 30) after this. */
  @Column({ type: 'timestamptz', nullable: true })
  featuredAt: Date | null;

  /** Manual ordering on the homepage; lower comes first. */
  @Column({ type: 'int', nullable: true })
  featuredOrder: number | null;

  /** Incremented on every significant (field-changing) profile update. */
  @Column({ type: 'int', default: 1 })
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
