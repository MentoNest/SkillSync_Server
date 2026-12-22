import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateProfileHistory1797552700000
  implements MigrationInterface
{
  name = 'CreateProfileHistory1797552700000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "profile_history" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "profileId" uuid NOT NULL,
        "profileType" character varying(10) NOT NULL,
        "fieldName" character varying(128) NOT NULL,
        "oldValue" jsonb NOT NULL,
        "newValue" jsonb NOT NULL,
        "changedBy" character varying(64) NOT NULL,
        "changeReason" character varying(16) NOT NULL,
        "changedAt" TIMESTAMP(3) WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_profile_history" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_profile_history_type" CHECK ("profileType" IN ('mentor', 'mentee')),
        CONSTRAINT "CHK_profile_history_reason" CHECK ("changeReason" IN ('user_edit', 'admin_edit', 'system'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_profile_history_user_changed"
      ON "profile_history" ("userId", "changedAt")
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_profile_history_profile"
      ON "profile_history" ("profileId")
    `);
    await queryRunner.query(`
      CREATE FUNCTION "reject_profile_history_mutation"()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'profile_history is append-only';
        RETURN NULL;
      END;
      $$ LANGUAGE plpgsql
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TR_profile_history_append_only"
      BEFORE UPDATE OR DELETE ON "profile_history"
      FOR EACH ROW EXECUTE FUNCTION "reject_profile_history_mutation"()
    `);
    await queryRunner.query(`
      CREATE TRIGGER "TR_profile_history_no_truncate"
      BEFORE TRUNCATE ON "profile_history"
      FOR EACH STATEMENT EXECUTE FUNCTION "reject_profile_history_mutation"()
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER "TR_profile_history_no_truncate" ON "profile_history"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TR_profile_history_append_only" ON "profile_history"`,
    );
    await queryRunner.query(
      `DROP FUNCTION "reject_profile_history_mutation"()`,
    );
    await queryRunner.query(`DROP TABLE "profile_history"`);
  }
}
