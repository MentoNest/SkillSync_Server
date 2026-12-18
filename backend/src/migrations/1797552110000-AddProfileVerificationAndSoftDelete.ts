import { MigrationInterface, QueryRunner } from 'typeorm';

/** Extends the profile tables from CreateUsersAndProfiles for verification and soft delete. */
export class AddProfileVerificationAndSoftDelete1797552110000
  implements MigrationInterface
{
  name = 'AddProfileVerificationAndSoftDelete1797552110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        ADD "avatarUrl" character varying(2048),
        ADD "averageRating" numeric(3,2) NOT NULL DEFAULT 0,
        ADD "totalSessions" integer NOT NULL DEFAULT 0,
        ADD "isVerified" boolean NOT NULL DEFAULT false,
        ADD "verifiedAt" TIMESTAMP WITH TIME ZONE,
        ADD "verifiedBy" uuid,
        ADD "verificationNotes" text,
        ADD "verificationMethods" text,
        ADD "deletedAt" TIMESTAMP WITH TIME ZONE,
        ALTER COLUMN "skills" DROP NOT NULL,
        ALTER COLUMN "bio" SET DEFAULT ''`);
    await queryRunner.query(
      `CREATE INDEX "IDX_mentor_profiles_is_verified" ON "mentor_profiles" ("isVerified")`,
    );
    await queryRunner.query(
      `ALTER TABLE "mentee_profiles" ADD "deletedAt" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_users_display_name" ON "users" ("displayName")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_users_deleted_at" ON "users" ("deletedAt")`,
    );
    await queryRunner.query(`CREATE TYPE "verification_requests_status_enum" AS ENUM ('pending', 'approved', 'rejected')`);
    await queryRunner.query(`
      CREATE TABLE "verification_requests" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "requestedBy" uuid NOT NULL,
        "message" text,
        "status" "verification_requests_status_enum" NOT NULL DEFAULT 'pending',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_verification_requests" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_verification_requests_mentor" ON "verification_requests" ("mentorId")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_verification_requests_status" ON "verification_requests" ("status")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "verification_requests"`);
    await queryRunner.query(`DROP TYPE "verification_requests_status_enum"`);
    await queryRunner.query(`DROP INDEX "IDX_users_deleted_at"`);
    await queryRunner.query(`DROP INDEX "IDX_users_display_name"`);
    await queryRunner.query(`ALTER TABLE "mentee_profiles" DROP COLUMN "deletedAt"`);
    await queryRunner.query(`DROP INDEX "IDX_mentor_profiles_is_verified"`);
    await queryRunner.query(`
      ALTER TABLE "mentor_profiles"
        DROP COLUMN "deletedAt", DROP COLUMN "verificationMethods",
        DROP COLUMN "verificationNotes", DROP COLUMN "verifiedBy",
        DROP COLUMN "verifiedAt", DROP COLUMN "isVerified",
        DROP COLUMN "totalSessions", DROP COLUMN "averageRating",
        DROP COLUMN "avatarUrl"`);
  }
}
