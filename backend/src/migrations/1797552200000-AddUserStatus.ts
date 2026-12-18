import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The users table and `users_status_enum` come from CreateUsersAndProfiles
 * (value `pending`); issue #1801 names that state `pending_verification`.
 */
export class AddUserStatus1797552200000 implements MigrationInterface {
  name = 'AddUserStatus1797552200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "users_status_enum" RENAME VALUE 'pending' TO 'pending_verification'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "users_status_enum" RENAME VALUE 'pending_verification' TO 'pending'`,
    );
  }
}
