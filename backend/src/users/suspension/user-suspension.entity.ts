import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('user_suspensions')
export class UserSuspension {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'uuid' })
  suspendedBy: string;

  @CreateDateColumn({ type: 'timestamptz' })
  suspendedAt: Date;

  /** NULL means permanent. */
  @Column({ type: 'timestamptz', nullable: true })
  suspendedUntil: Date | null;

  /** Set when an admin unsuspends or the suspension expires. */
  @Column({ type: 'timestamptz', nullable: true })
  liftedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  liftedBy: string | null;
}
