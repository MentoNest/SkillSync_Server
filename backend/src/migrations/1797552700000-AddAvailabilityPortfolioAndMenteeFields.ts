import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAvailabilityPortfolioAndMenteeFields1797552700000 implements MigrationInterface {
  name = 'AddAvailabilityPortfolioAndMenteeFields1797552700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mentee_profiles"
        ADD "goals" text,
        ADD "preferredMentoringStyles" text,
        ADD "timeCommitmentHoursPerWeek" integer,
        ADD "professionalBackground" text,
        ADD "jobTitle" character varying(200),
        ADD "industry" character varying(200),
        ADD "portfolioLinks" text`);

    await queryRunner.query(`
      CREATE TABLE "availability_slots" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "dayOfWeek" integer NOT NULL,
        "startTime" character varying(5) NOT NULL,
        "endTime" character varying(5) NOT NULL,
        "timezone" character varying(64) NOT NULL DEFAULT 'UTC',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_availability_slots" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_availability_slots_mentor" ON "availability_slots" ("mentorId")`,
    );

    await queryRunner.query(`
      CREATE TABLE "availability_exceptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "date" date NOT NULL,
        "startTime" character varying(5),
        "endTime" character varying(5),
        "reason" character varying(500) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_availability_exceptions" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_availability_exceptions_mentor" ON "availability_exceptions" ("mentorId")`,
    );

    await queryRunner.query(`
      CREATE TABLE "portfolio_links" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "platform" character varying(32) NOT NULL,
        "url" character varying(2048) NOT NULL,
        "title" character varying(100),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_portfolio_links" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_portfolio_links_user" ON "portfolio_links" ("userId")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_portfolio_links_user_url" ON "portfolio_links" ("userId", "url")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_portfolio_links_user_url"`);
    await queryRunner.query(`DROP INDEX "IDX_portfolio_links_user"`);
    await queryRunner.query(`DROP TABLE "portfolio_links"`);
    await queryRunner.query(`DROP INDEX "IDX_availability_exceptions_mentor"`);
    await queryRunner.query(`DROP TABLE "availability_exceptions"`);
    await queryRunner.query(`DROP INDEX "IDX_availability_slots_mentor"`);
    await queryRunner.query(`DROP TABLE "availability_slots"`);
    await queryRunner.query(`
      ALTER TABLE "mentee_profiles"
        DROP COLUMN "portfolioLinks", DROP COLUMN "industry", DROP COLUMN "jobTitle",
        DROP COLUMN "professionalBackground", DROP COLUMN "timeCommitmentHoursPerWeek",
        DROP COLUMN "preferredMentoringStyles", DROP COLUMN "goals"`);
  }
}
