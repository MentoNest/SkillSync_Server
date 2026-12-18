import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFeaturedMentorFields1797552400000 implements MigrationInterface {
  name = 'AddFeaturedMentorFields1797552400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "mentor_profiles" ADD "isFeatured" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "mentor_profiles" ADD "featuredAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(`ALTER TABLE "mentor_profiles" ADD "featuredOrder" integer`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mentor_profiles_featured" ON "mentor_profiles" ("isFeatured", "featuredOrder")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_mentor_profiles_featured"`);
    await queryRunner.query(`ALTER TABLE "mentor_profiles" DROP COLUMN "featuredOrder"`);
    await queryRunner.query(`ALTER TABLE "mentor_profiles" DROP COLUMN "featuredAt"`);
    await queryRunner.query(`ALTER TABLE "mentor_profiles" DROP COLUMN "isFeatured"`);
  }
}
