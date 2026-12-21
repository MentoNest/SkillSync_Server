import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds an optimistic-concurrency version counter to both profile tables. */
export class AddProfileVersion1797552800000 implements MigrationInterface {
  name = 'AddProfileVersion1797552800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        ADD "version" integer NOT NULL DEFAULT 1`);
    await queryRunner.query(`
      ALTER TABLE "mentee_profiles"
        ADD "version" integer NOT NULL DEFAULT 1`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mentee_profiles" DROP COLUMN "version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "mentor_profiles" DROP COLUMN "version"`,
    );
  }
}
