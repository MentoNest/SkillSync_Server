import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  BeforeInsert,
  BeforeUpdate,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../user/user.entity';

@Entity('mentor_profiles')
@Index('idx_mentor_wallet', ['walletAddress'], { unique: true })
export class MentorProfile {
  @ApiProperty({ description: 'Auto-generated UUID.', example: 'a1b2c3d4-...' })
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ApiProperty({
    description: 'Stellar wallet address of the owning user.',
    example: 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37',
  })
  @Column({ name: 'wallet_address', type: 'varchar', length: 56 })
  walletAddress!: string;

  @OneToOne(() => User, (user) => user.mentorProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'wallet_address', referencedColumnName: 'walletAddress' })
  user?: User;

  @ApiProperty({
    description: 'Short professional bio.',
    example: 'Senior engineer with 10 years in distributed systems.',
    maxLength: 500,
  })
  @Column({ name: 'bio', type: 'varchar', length: 500 })
  bio!: string;

  @ApiProperty({
    description: 'List of skill tags the mentor teaches.',
    example: ['TypeScript', 'NestJS', 'PostgreSQL'],
    type: [String],
  })
  @Column({ name: 'skills', type: 'jsonb' })
  skills!: string[];

  @ApiProperty({ description: 'Areas of professional expertise.', type: [String] })
  @Column({ name: 'expertise_areas', type: 'jsonb', default: [] })
  expertiseAreas!: string[];

  @ApiProperty({ description: 'Years of professional experience.', minimum: 0, maximum: 80 })
  @Column({ name: 'years_of_experience', type: 'smallint', default: 0 })
  yearsOfExperience!: number;

  @ApiPropertyOptional({ description: 'Current professional role.', maxLength: 120, nullable: true })
  @Column({ name: 'current_role', type: 'varchar', length: 120, nullable: true })
  currentRole!: string | null;

  @ApiPropertyOptional({ description: 'Current company.', maxLength: 120, nullable: true })
  @Column({ name: 'company', type: 'varchar', length: 120, nullable: true })
  company!: string | null;

  @ApiProperty({ description: 'Education history.', type: [String] })
  @Column({ name: 'education', type: 'jsonb', default: [] })
  education!: string[];

  @ApiProperty({ description: 'Professional certifications.', type: [String] })
  @Column({ name: 'certifications', type: 'jsonb', default: [] })
  certifications!: string[];

  @ApiPropertyOptional({ description: 'Description of the mentor’s mentoring style.', maxLength: 500, nullable: true })
  @Column({ name: 'mentoring_style', type: 'varchar', length: 500, nullable: true })
  mentoringStyle!: string | null;

  @ApiPropertyOptional({
    description: 'Hourly rate in USD cents (e.g. 5000 = $50.00). Null means free / arrange offline.',
    example: 5000,
    nullable: true,
  })
  @Column({ name: 'hourly_rate_usd_cents', type: 'int', nullable: true })
  hourlyRateUsdCents!: number | null;

  @ApiProperty({
    description: 'Maximum number of active mentees this mentor will accept.',
    example: 3,
  })
  @Column({ name: 'max_mentees', type: 'smallint', default: 3 })
  maxMentees!: number;

  @ApiProperty({
    description: 'Languages the mentor is comfortable working in.',
    example: ['English', 'Spanish'],
    type: [String],
  })
  @Column({ name: 'languages', type: 'jsonb', default: [] })
  languages!: string[];

  @ApiProperty({
    description: 'Profile is visible in search results.',
    example: true,
  })
  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @ApiProperty({ description: 'Whether the mentor has been verified.' })
  @Column({ name: 'is_verified', type: 'boolean', default: false })
  isVerified!: boolean;

  @ApiProperty({ description: 'Total mentoring hours completed.' })
  @Column({ name: 'total_mentoring_hours', type: 'int', default: 0 })
  totalMentoringHours!: number;

  @ApiProperty({ description: 'Average review rating from 0 to 5.' })
  @Column({ name: 'average_rating', type: 'numeric', precision: 3, scale: 2, default: 0 })
  averageRating!: number;

  @ApiProperty({ description: 'Number of reviews received.' })
  @Column({ name: 'review_count', type: 'int', default: 0 })
  reviewCount!: number;

  @ApiProperty({ description: 'Completion percentage of editable professional profile details.', minimum: 0, maximum: 100 })
  @Column({ name: 'profile_completion_percentage', type: 'smallint', default: 0 })
  profileCompletionPercentage!: number;

  @BeforeInsert()
  @BeforeUpdate()
  updateCompletionPercentage(): void {
    const completedFields = [
      Boolean(this.bio?.trim()),
      this.skills?.length > 0,
      this.expertiseAreas?.length > 0,
      this.yearsOfExperience > 0,
      Boolean(this.currentRole?.trim()),
      Boolean(this.company?.trim()),
      this.education?.length > 0,
      this.certifications?.length > 0,
      this.languages?.length > 0,
      Boolean(this.mentoringStyle?.trim()),
    ];
    this.profileCompletionPercentage = Math.round(
      (completedFields.filter(Boolean).length / completedFields.length) * 100,
    );
  }

  @ApiProperty({ description: 'UTC creation timestamp.' })
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz', precision: 3 })
  createdAt!: Date;

  @ApiProperty({ description: 'UTC last-updated timestamp.' })
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz', precision: 3 })
  updatedAt!: Date;
}
