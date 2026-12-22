import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnhanceMentorProfiles1795178000000 implements MigrationInterface {
  name = 'EnhanceMentorProfiles1795178000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE mentor_profiles
        ADD COLUMN expertise_areas JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN years_of_experience SMALLINT NOT NULL DEFAULT 0
          CHECK (years_of_experience BETWEEN 0 AND 80),
        ADD COLUMN current_role VARCHAR(120) NULL,
        ADD COLUMN company VARCHAR(120) NULL,
        ADD COLUMN education JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN certifications JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN mentoring_style VARCHAR(500) NULL,
        ADD COLUMN is_verified BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN total_mentoring_hours INT NOT NULL DEFAULT 0
          CHECK (total_mentoring_hours >= 0),
        ADD COLUMN average_rating DOUBLE PRECISION NOT NULL DEFAULT 0
          CHECK (average_rating BETWEEN 0 AND 5),
        ADD COLUMN review_count INT NOT NULL DEFAULT 0
          CHECK (review_count >= 0),
        ADD COLUMN profile_completion_percentage SMALLINT NOT NULL DEFAULT 0
          CHECK (profile_completion_percentage BETWEEN 0 AND 100)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_mentor_profiles_active_rating
        ON mentor_profiles (is_active, average_rating DESC)
    `);
    await queryRunner.query(`
      CREATE INDEX idx_mentor_profiles_expertise_areas
        ON mentor_profiles USING GIN (expertise_areas)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_mentor_profiles_expertise_areas`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_mentor_profiles_active_rating`);
    await queryRunner.query(`
      ALTER TABLE mentor_profiles
        DROP COLUMN profile_completion_percentage,
        DROP COLUMN review_count,
        DROP COLUMN average_rating,
        DROP COLUMN total_mentoring_hours,
        DROP COLUMN is_verified,
        DROP COLUMN mentoring_style,
        DROP COLUMN certifications,
        DROP COLUMN education,
        DROP COLUMN company,
        DROP COLUMN current_role,
        DROP COLUMN years_of_experience,
        DROP COLUMN expertise_areas
    `);
  }
}