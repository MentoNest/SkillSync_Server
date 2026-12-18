import {
  BeforeInsert,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { UserStatus } from '../enums/user-status.enum';
import { defaultDisplayName } from '../username/display-name';
import { Role } from './role.entity';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 56 })
  walletAddress: string;

  @Index()
  @Column({ type: 'enum', enum: UserStatus, default: UserStatus.Active })
  status: UserStatus;

  /** Stored lowercase; unique at the database level. Nullable for existing users. */
  @Column({ type: 'varchar', length: 30, nullable: true, unique: true })
  username: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  usernameChangedAt: Date | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  displayName: string | null;

  @ManyToMany(() => Role, { eager: true })
  @JoinTable({ name: 'user_roles' })
  roles: Role[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @BeforeInsert()
  setDefaultDisplayName(): void {
    if (!this.displayName) {
      this.displayName = defaultDisplayName(this.walletAddress);
    }
  }
}
