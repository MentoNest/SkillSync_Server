import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Extends `mentor_profiles` with the fields required by issue #1787:
 *   - yearsOfExperience, currentRole, company
 *   - languagesSpoken, mentoringStyleDescription
 *   - totalMentoringHours (default 0), reviewCount (default 0)
 *   - educationHistory (jsonb), certificationsHistory (jsonb)
 *
 * Also adds the search indexes on skills, hourlyRate, and averageRating.
 */
export class AddMentorProfileFields1797553100000 implements MigrationInterface {
  name = 'AddMentorProfileFields1797553100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // New columns
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        ADD COLUMN IF NOT EXISTS "yearsOfExperience"       integer,
        ADD COLUMN IF NOT EXISTS "currentRole"             character varying(200),
        ADD COLUMN IF NOT EXISTS "company"                 character varying(200),
        ADD COLUMN IF NOT EXISTS "languagesSpoken"         text,
        ADD COLUMN IF NOT EXISTS "mentoringStyleDescription" text,
        ADD COLUMN IF NOT EXISTS "totalMentoringHours"     numeric(10,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "reviewCount"             integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "educationHistory"        jsonb,
        ADD COLUMN IF NOT EXISTS "certificationsHistory"   jsonb
    `);

    // Search indexes (issue #1787 requirement)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_skills"
        ON "mentor_profiles" ("skills")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_hourly_rate"
        ON "mentor_profiles" ("hourlyRate")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_avg_rating"
        ON "mentor_profiles" ("averageRating")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_mentor_profiles_avg_rating"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_mentor_profiles_hourly_rate"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_mentor_profiles_skills"`,
    );

    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        DROP COLUMN IF EXISTS "certificationsHistory",
        DROP COLUMN IF EXISTS "educationHistory",
        DROP COLUMN IF EXISTS "reviewCount",
        DROP COLUMN IF EXISTS "totalMentoringHours",
        DROP COLUMN IF EXISTS "mentoringStyleDescription",
        DROP COLUMN IF EXISTS "languagesSpoken",
        DROP COLUMN IF EXISTS "company",
        DROP COLUMN IF EXISTS "currentRole",
        DROP COLUMN IF EXISTS "yearsOfExperience"
    `);
  }
}
