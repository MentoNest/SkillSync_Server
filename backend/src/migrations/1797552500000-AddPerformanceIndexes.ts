import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fills the remaining indexing gaps from the performance audit (#1808):
 * auth/filter composites, discovery indexes, foreign-key lookups and the
 * normalized availability-slot table used by scheduling.
 */
export class AddPerformanceIndexes1797552500000 implements MigrationInterface {
  name = 'AddPerformanceIndexes1797552500000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "role" character varying(32) NOT NULL DEFAULT 'user'`,
    );
    await queryRunner.query(`
      UPDATE "users" u
      SET "role" = COALESCE((
        SELECT r."name"
        FROM "user_roles" ur
        JOIN "roles" r ON r."id" = ur."rolesId"
        WHERE ur."usersId" = u."id"
        ORDER BY CASE WHEN r."name" = 'admin' THEN 0 ELSE 1 END, r."name"
        LIMIT 1
      ), u."role")
      WHERE EXISTS (SELECT 1 FROM "user_roles" ur WHERE ur."usersId" = u."id")
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_users_wallet_status" ON "users" ("walletAddress", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_users_role_status_created_at" ON "users" ("role", "status", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_users_status_created_at" ON "users" ("status", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_roles_user_role" ON "user_roles" ("usersId", "rolesId")`,
    );

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_verified_rating" ON "mentor_profiles" ("isVerified", "averageRating" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_hourly_rate" ON "mentor_profiles" ("hourlyRate")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mentor_profiles_search" ON "mentor_profiles" USING GIN (to_tsvector('simple', coalesce("bio", '') || ' ' || coalesce("skills", '')))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_mentee_profiles_user" ON "mentee_profiles" ("userId")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "availability_slots" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "dayOfWeek" integer NOT NULL,
        "startTime" character varying(5) NOT NULL,
        "endTime" character varying(5) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_availability_slots" PRIMARY KEY ("id"),
        CONSTRAINT "FK_availability_slots_mentor" FOREIGN KEY ("mentorId") REFERENCES "mentor_profiles"("userId") ON DELETE CASCADE,
        CONSTRAINT "CHK_availability_slots_day" CHECK ("dayOfWeek" BETWEEN 0 AND 6)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_availability_slots_mentor_day" ON "availability_slots" ("mentorId", "dayOfWeek")`,
    );

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_user_suspensions_user_lifted" ON "user_suspensions" ("userId", "liftedAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_verification_requests_mentor_status" ON "verification_requests" ("mentorId", "status")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_verification_requests_requested_by" ON "verification_requests" ("requestedBy")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_actor_created" ON "audit_logs" ("actorId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_target_created" ON "audit_logs" ("targetId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_audit_logs_created_at" ON "audit_logs" ("createdAt")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_logs_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_logs_target_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_audit_logs_actor_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_verification_requests_requested_by"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_verification_requests_mentor_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_suspensions_user_lifted"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_availability_slots_mentor_day"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "availability_slots"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mentee_profiles_user"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mentor_profiles_search"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mentor_profiles_hourly_rate"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_mentor_profiles_verified_rating"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_user_roles_user_role"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_status_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_role_status_created_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_users_wallet_status"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "role"`);
  }
}
