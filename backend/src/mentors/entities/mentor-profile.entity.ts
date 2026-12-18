import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('mentor_profiles')
@Index('IDX_mentor_profiles_featured', ['isFeatured', 'featuredOrder'])
export class MentorProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @Column({ type: 'text', default: '' })
  bio: string;

  @Column({ type: 'simple-array', nullable: true })
  skills: string[] | null;

  @Column({ type: 'boolean', default: false })
  isFeatured: boolean;

  /** Featuring expires `FEATURED_DURATION_DAYS` (default 30) after this. */
  @Column({ type: 'timestamptz', nullable: true })
  featuredAt: Date | null;

  /** Manual ordering on the homepage; lower comes first. */
  @Column({ type: 'int', nullable: true })
  featuredOrder: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
