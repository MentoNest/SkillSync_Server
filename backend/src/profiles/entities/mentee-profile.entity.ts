import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum SkillLevel {
  Beginner = 'beginner',
  Intermediate = 'intermediate',
  Advanced = 'advanced',
}

export const MENTORING_STYLES = [
  'career_advice',
  'technical_skills',
  'interview_prep',
  'code_review',
  'project_guidance',
] as const;

/** Fields that count towards the completion percentage. */
const COMPLETION_FIELDS = [
  'learningGoals',
  'goals',
  'skillLevel',
  'interests',
  'preferredMentoringStyles',
  'timeCommitmentHoursPerWeek',
  'professionalBackground',
  'jobTitle',
  'industry',
] as const;

@Entity('mentee_profiles')
export class MenteeProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => User, (user) => user.menteeProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: User;

  /** Legacy free-text goals; kept so existing profiles keep working. */
  @Column({ type: 'text' })
  learningGoals: string;

  /** Structured goals, each at most 500 characters. */
  @Column({ type: 'simple-array', nullable: true })
  goals: string[] | null;

  @Column({ type: 'enum', enum: SkillLevel })
  skillLevel: SkillLevel;

  @Column({ type: 'simple-array' })
  interests: string[];

  @Column({ type: 'simple-array', nullable: true })
  preferredMentoringStyles: string[] | null;

  @Column({ type: 'int', nullable: true })
  timeCommitmentHoursPerWeek: number | null;

  @Column({ type: 'text', nullable: true })
  professionalBackground: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  jobTitle: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  industry: string | null;

  /** Convenience list mirrored from the structured portfolio-links table. */
  @Column({ type: 'simple-array', nullable: true })
  portfolioLinks: string[] | null;

  /** Incremented on every significant (field-changing) profile update. */
  @Column({ type: 'int', default: 1 })
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;

  /** Percentage of profile fields that are filled in (0–100). */
  get completionPercentage(): number {
    const filled = COMPLETION_FIELDS.filter((field) => {
      const value = this[field];
      return Array.isArray(value)
        ? value.length > 0
        : value !== null && value !== undefined && value !== '';
    }).length;
    return Math.round((filled / COMPLETION_FIELDS.length) * 100);
  }
}
