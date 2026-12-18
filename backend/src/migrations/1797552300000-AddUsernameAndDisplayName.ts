import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUsernameAndDisplayName1797552300000 implements MigrationInterface {
  name = 'AddUsernameAndDisplayName1797552300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // username is nullable so existing users keep working until they pick one.
    await queryRunner.query(`ALTER TABLE "users" ADD "username" character varying(30)`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "UQ_users_username" UNIQUE ("username")`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "usernameChangedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "displayName" character varying(50)`,
    );
    // Backfill the default display name (wallet prefix) for existing users.
    await queryRunner.query(
      `UPDATE "users" SET "displayName" = left("walletAddress", 8) WHERE "displayName" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "displayName"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "usernameChangedAt"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "UQ_users_username"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "username"`);
  }
}
