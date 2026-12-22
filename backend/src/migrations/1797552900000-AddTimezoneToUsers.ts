import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTimezoneToUsers1797552900000 implements MigrationInterface {
  name = 'AddTimezoneToUsers1797552900000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "timezone" character varying(64)
    `);
    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "timezone" SET DEFAULT 'UTC'
    `);
    await queryRunner.query(`
      UPDATE "users" SET "timezone" = 'UTC' WHERE "timezone" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ALTER COLUMN "timezone" DROP DEFAULT
    `);
  }
}
