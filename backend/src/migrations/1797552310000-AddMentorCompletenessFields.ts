import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMentorCompletenessFields1797552310000 implements MigrationInterface {
  name = 'AddMentorCompletenessFields1797552310000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        ADD "availabilitySlots" jsonb,
        ADD "portfolioLinks" text,
        ADD "education" text,
        ADD "certifications" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        DROP COLUMN "certifications", DROP COLUMN "education",
        DROP COLUMN "portfolioLinks", DROP COLUMN "availabilitySlots"`);
  }
}
