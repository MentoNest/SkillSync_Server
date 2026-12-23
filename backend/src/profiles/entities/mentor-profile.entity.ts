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

export interface EducationEntry {
  institution: string;
  degree?: string;
  fieldOfStudy?: string;
  startYear?: number;
  endYear?: number;
}

export interface CertificationEntry {
  name: string;
  issuer?: string;
  issuedYear?: number;
  expiryYear?: number;
  credentialUrl?: string;
}

export enum VerificationMethod {
  Email = 'email',
  Id = 'id',
  Credential = 'credential',
}

/** Fields that count toward the mentor profile completion percentage (0–100). */
export const MENTOR_COMPLETION_FIELDS = [
  'bio',
  'skills',
  'hourlyRate',
  'expertise',
  'avatarUrl',
  'availabilitySlots',
  'yearsOfExperience',
  'currentRole',
  'languagesSpoken',
  'mentoringStyleDescription',
] as const;

export type MentorCompletionField = (typeof MENTOR_COMPLETION_FIELDS)[number];

@Entity('mentor_profiles')
@Index('IDX_mentor_profiles_featured', ['isFeatured', 'featuredOrder'])
@Index('IDX_mentor_profiles_verified_rating', ['isVerified', 'averageRating'])
@Index('IDX_mentor_profiles_hourly_rate', ['hourlyRate'])
@Index('IDX_mentor_profiles_avg_rating', ['averageRating'])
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

  /** Professional bio, up to 1000 characters. */
  @Column({ type: 'text', default: '' })
  bio: string;

  /** Up to 20 skills the mentor can teach. Indexed for search. */
  @Index('IDX_mentor_profiles_skills')
  @Column({ type: 'simple-array', nullable: true })
  skills: string[] | null;

  @Column({ type: 'simple-array', nullable: true })
  expertise: string[] | null;

  /** Hourly rate in USD; valid range 0–1000. */
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 })
  hourlyRate: string;

  @Column({ type: 'numeric', precision: 3, scale: 2, default: 0 })
  averageRating: string;

  @Column({ type: 'int', default: 0 })
  totalSessions: number;

  /** Total mentoring hours accumulated across all completed sessions. */
  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0 })
  totalMentoringHours: string;

  /** Number of reviews received. */
  @Column({ type: 'int', default: 0 })
  reviewCount: number;

  /** Years of professional experience. */
  @Column({ type: 'int', nullable: true })
  yearsOfExperience: number | null;

  /** Current job title / role. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  currentRole: string | null;

  /** Current employer or company. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  company: string | null;

  /** Languages the mentor can conduct sessions in. */
  @Column({ type: 'simple-array', nullable: true })
  languagesSpoken: string[] | null;

  /** Free-text description of how the mentor prefers to run sessions. */
  @Column({ type: 'text', nullable: true })
  mentoringStyleDescription: string | null;

  /**
   * Structured education history stored as a JSON array.
   * Each entry: { institution, degree?, fieldOfStudy?, startYear?, endYear? }
   */
  @Column({ type: 'jsonb', nullable: true })
  educationHistory: EducationEntry[] | null;

  /**
   * Structured certifications stored as a JSON array.
   * Each entry: { name, issuer?, issuedYear?, expiryYear?, credentialUrl? }
   */
  @Column({ type: 'jsonb', nullable: true })
  certificationsHistory: CertificationEntry[] | null;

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

  /**
   * @deprecated Use `educationHistory` (jsonb) instead.
   * Kept for backward compatibility with older clients reading this field.
   */
  @Column({ type: 'text', nullable: true })
  education: string | null;

  /**
   * @deprecated Use `certificationsHistory` (jsonb) instead.
   * Kept for backward compatibility with older clients reading this field.
   */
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

  /** Percentage of tracked completion fields that are filled in (0–100). */
  get completionPercentage(): number {
    const entity = this as unknown as Record<string, unknown>;
    const filled = MENTOR_COMPLETION_FIELDS.filter((field) => {
      const value = entity[field];
      if (value === null || value === undefined) return false;
      if (typeof value === 'string') {
        // hourlyRate arrives as a numeric string; "0" counts as unfilled
        if (field === 'hourlyRate') return Number(value) > 0;
        return value.trim().length > 0;
      }
      if (typeof value === 'number') return value > 0;
      if (Array.isArray(value)) return value.length > 0;
      return true;
    }).length;
    return Math.round((filled / MENTOR_COMPLETION_FIELDS.length) * 100);
  }
}
