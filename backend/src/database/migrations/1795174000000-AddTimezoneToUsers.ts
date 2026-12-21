import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTimezoneToUsers1795174000000 implements MigrationInterface {
  name = 'AddTimezoneToUsers1795174000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "timezone" varchar(64) NOT NULL DEFAULT 'UTC'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN "timezone"
    `);
  }
}
