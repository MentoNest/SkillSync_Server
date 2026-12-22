import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum SessionStatus {
  Pending = 'pending',
  Confirmed = 'confirmed',
  Cancelled = 'cancelled',
  Completed = 'completed',
}

export const ACTIVE_SESSION_STATUSES = [
  SessionStatus.Pending,
  SessionStatus.Confirmed,
];

@Entity('sessions')
@Index('IDX_sessions_mentor_start', ['mentorId', 'scheduledStart'])
@Index('IDX_sessions_mentee_start', ['menteeId', 'scheduledStart'])
@Index('IDX_sessions_status_start', ['status', 'scheduledStart'])
export class Session {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  mentorId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'mentorId' })
  mentor: User;

  @Column({ type: 'uuid' })
  menteeId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'menteeId' })
  mentee: User;

  @Column({ type: 'varchar', length: 200, default: 'Mentoring session' })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'timestamptz' })
  scheduledStart: Date;

  @Column({ type: 'timestamptz' })
  scheduledEnd: Date;

  @Column({ type: 'int' })
  durationMinutes: number;

  @Column({ type: 'varchar', length: 64, default: 'UTC' })
  timezone: string;

  @Column({
    type: 'enum',
    enum: SessionStatus,
    enumName: 'sessions_status_enum',
    default: SessionStatus.Pending,
  })
  status: SessionStatus;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  meetingUrl: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: '0' })
  price: string;

  @Column({ type: 'uuid', nullable: true })
  cancelledById: string | null;

  @Column({ type: 'text', nullable: true })
  cancellationReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
