import { MigrationInterface, QueryRunner } from 'typeorm';

/** Supports role filtering and the soft-delete / verification lookups. */
export class AddUserSearchIndexes1797552100000 implements MigrationInterface {
  name = 'AddUserSearchIndexes1797552100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_roles_role" ON "user_roles" ("rolesId")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_users_display_name_lower" ON "users" (lower("displayName"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_display_name_lower"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_roles_role"`);
  }
}
