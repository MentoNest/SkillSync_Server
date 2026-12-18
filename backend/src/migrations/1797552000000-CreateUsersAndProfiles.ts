import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUsersAndProfiles1797552000000 implements MigrationInterface {
  name = 'CreateUsersAndProfiles1797552000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(
      `CREATE TYPE "users_status_enum" AS ENUM ('active', 'pending', 'suspended', 'deleted')`,
    );
    await queryRunner.query(
      `CREATE TYPE "mentee_profiles_skilllevel_enum" AS ENUM ('beginner', 'intermediate', 'advanced')`,
    );
    await queryRunner.query(`
      CREATE TABLE "roles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying NOT NULL,
        "permissions" text NOT NULL,
        CONSTRAINT "UQ_roles_name" UNIQUE ("name"),
        CONSTRAINT "PK_roles" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(`
      CREATE TABLE "users" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "walletAddress" character varying(56) NOT NULL,
        "email" character varying(255),
        "displayName" character varying(50),
        "status" "users_status_enum" NOT NULL DEFAULT 'active',
        "avatarUrl" character varying(2048),
        "timezone" character varying(64),
        "locale" character varying(16),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "lastLoginAt" TIMESTAMP WITH TIME ZONE,
        "deletedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "UQ_users_email" UNIQUE ("email"),
        CONSTRAINT "PK_users" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_users_wallet_address" ON "users" ("walletAddress")`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_users_status" ON "users" ("status")`);
    await queryRunner.query(
      `CREATE INDEX "IDX_users_created_at" ON "users" ("createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_users_last_login_at" ON "users" ("lastLoginAt")`,
    );
    await queryRunner.query(`
      CREATE TABLE "user_roles" (
        "usersId" uuid NOT NULL,
        "rolesId" uuid NOT NULL,
        CONSTRAINT "PK_user_roles" PRIMARY KEY ("usersId", "rolesId"),
        CONSTRAINT "FK_user_roles_user" FOREIGN KEY ("usersId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_roles_role" FOREIGN KEY ("rolesId") REFERENCES "roles"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_user_roles_role" ON "user_roles" ("rolesId")`,
    );
    await queryRunner.query(`
      CREATE TABLE "mentor_profiles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "bio" text NOT NULL,
        "skills" text NOT NULL,
        "hourlyRate" numeric(10,2) NOT NULL,
        "expertise" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_mentor_profiles_user" UNIQUE ("userId"),
        CONSTRAINT "PK_mentor_profiles" PRIMARY KEY ("id"),
        CONSTRAINT "FK_mentor_profiles_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "mentee_profiles" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "learningGoals" text NOT NULL,
        "skillLevel" "mentee_profiles_skilllevel_enum" NOT NULL,
        "interests" text NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_mentee_profiles_user" UNIQUE ("userId"),
        CONSTRAINT "PK_mentee_profiles" PRIMARY KEY ("id"),
        CONSTRAINT "FK_mentee_profiles_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )`);
    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "action" character varying NOT NULL,
        "actorId" character varying,
        "targetId" character varying,
        "metadata" jsonb,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_action" ON "audit_logs" ("action")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "audit_logs"`);
    await queryRunner.query(`DROP TABLE "mentee_profiles"`);
    await queryRunner.query(`DROP TABLE "mentor_profiles"`);
    await queryRunner.query(`DROP TABLE "user_roles"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TABLE "roles"`);
    await queryRunner.query(`DROP TYPE "mentee_profiles_skilllevel_enum"`);
    await queryRunner.query(`DROP TYPE "users_status_enum"`);
  }
}
