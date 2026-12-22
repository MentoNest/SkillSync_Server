import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export const PLATFORMS = [
  'github',
  'linkedin',
  'twitter_x',
  'personal_website',
  'behance',
  'dribbble',
  'medium',
  'dev_to',
  'youtube',
] as const;

export type PortfolioPlatform = (typeof PLATFORMS)[number];

@Entity('portfolio_links')
@Index('IDX_portfolio_links_user', ['userId'])
@Index('IDX_portfolio_links_user_url', ['userId', 'url'], { unique: true })
export class PortfolioLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 32 })
  platform: PortfolioPlatform;

  @Column({ type: 'varchar', length: 2048 })
  url: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  title: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
