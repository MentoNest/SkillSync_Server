import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const ADMIN_ROLE = 'admin';
export const MENTOR_ROLE = 'mentor';
export const MENTEE_ROLE = 'mentee';

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', unique: true })
  name: string;

  /** `*` grants every permission. */
  @Column({ type: 'simple-array' })
  permissions: string[];
}
