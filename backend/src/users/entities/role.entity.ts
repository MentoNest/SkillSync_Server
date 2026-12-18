import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const ADMIN_ROLE = 'admin';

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
