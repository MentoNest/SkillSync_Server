import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export enum VerificationRequestStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
}

/** Admin task created when a mentor asks to be verified. */
@Entity('verification_requests')
export class VerificationRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  mentorId: string;

  @Column({ type: 'uuid' })
  requestedBy: string;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Index()
  @Column({
    type: 'enum',
    enum: VerificationRequestStatus,
    default: VerificationRequestStatus.Pending,
  })
  status: VerificationRequestStatus;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
