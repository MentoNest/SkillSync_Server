import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** One-off override (vacation, holiday) for a specific UTC date. */
@Entity('availability_exceptions')
@Index('IDX_availability_exceptions_mentor', ['mentorId'])
export class AvailabilityException {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  mentorId: string;

  /** Calendar date in UTC, `YYYY-MM-DD`. */
  @Column({ type: 'date' })
  date: string;

  /** `null` means the whole day is blocked. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  startTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  endTime: string | null;

  @Column({ type: 'varchar', length: 500 })
  reason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
