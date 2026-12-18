import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserStatus1797552200000 implements MigrationInterface {
  name = 'AddUserStatus1797552200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "users_status_enum" AS ENUM ('active', 'pending_verification', 'suspended', 'deleted')`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "status" "users_status_enum" NOT NULL DEFAULT 'active'`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_users_status" ON "users" ("status")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_users_status"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "status"`);
    await queryRunner.query(`DROP TYPE "users_status_enum"`);
  }
}
