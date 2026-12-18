import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserSuspensions1797552210000 implements MigrationInterface {
  name = 'CreateUserSuspensions1797552210000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "user_suspensions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "reason" text NOT NULL,
        "suspendedBy" uuid NOT NULL,
        "suspendedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "suspendedUntil" TIMESTAMP WITH TIME ZONE,
        "liftedAt" TIMESTAMP WITH TIME ZONE,
        "liftedBy" uuid,
        CONSTRAINT "PK_user_suspensions" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_user_suspensions_user" ON "user_suspensions" ("userId")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_suspensions"`);
  }
}
