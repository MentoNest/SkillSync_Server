import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** Weekly recurring availability. Times are stored in UTC as `HH:mm`. */
@Entity('availability_slots')
@Index('IDX_availability_slots_mentor', ['mentorId'])
export class AvailabilitySlot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** User id of the mentor who owns this slot. */
  @Column({ type: 'uuid' })
  mentorId: string;

  /** 0 = Sunday … 6 = Saturday, in UTC. */
  @Column({ type: 'int' })
  dayOfWeek: number;

  @Column({ type: 'varchar', length: 5 })
  startTime: string;

  @Column({ type: 'varchar', length: 5 })
  endTime: string;

  /** IANA zone used only when rendering the slot to a human. */
  @Column({ type: 'varchar', length: 64, default: 'UTC' })
  timezone: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
