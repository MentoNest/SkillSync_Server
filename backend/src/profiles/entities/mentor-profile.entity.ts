import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export interface AvailabilitySlot {
  dayOfWeek: number;
  start: string;
  end: string;
}

@Entity('mentor_profiles')
export class MentorProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @Column({ type: 'text', nullable: true })
  bio: string | null;

  @Column({ type: 'simple-array', nullable: true })
  skills: string[] | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: true })
  hourlyRate: string | null;

  @Column({ type: 'simple-array', nullable: true })
  expertise: string[] | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  avatarUrl: string | null;

  @Column({ type: 'jsonb', nullable: true })
  availabilitySlots: AvailabilitySlot[] | null;

  @Column({ type: 'simple-array', nullable: true })
  portfolioLinks: string[] | null;

  @Column({ type: 'text', nullable: true })
  education: string | null;

  @Column({ type: 'simple-array', nullable: true })
  certifications: string[] | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
