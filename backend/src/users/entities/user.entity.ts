import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinTable,
  ManyToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { MenteeProfile } from '../../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../../profiles/entities/mentor-profile.entity';
import { UserStatus } from '../enums/user-status.enum';
import { Role } from './role.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 56 })
  walletAddress: string;

  @Column({ type: 'varchar', length: 255, nullable: true, unique: true })
  email: string | null;

  @Index()
  @Column({ type: 'varchar', length: 50, nullable: true })
  displayName: string | null;

  @Index()
  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.Active })
  status: UserStatus;

  @ManyToMany(() => Role, { eager: true })
  @JoinTable({ name: 'user_roles' })
  roles: Role[];

  @OneToOne(() => MentorProfile, (profile) => profile.user)
  mentorProfile?: MentorProfile;

  @OneToOne(() => MenteeProfile, (profile) => profile.user)
  menteeProfile?: MenteeProfile;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Set by soft delete; filtered out of every default query. */
  @Index()
  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
