import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSessionsChatNotifications1797552600000
  implements MigrationInterface
{
  name = 'CreateSessionsChatNotifications1797552600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "sessions_status_enum" AS ENUM ('pending', 'confirmed', 'cancelled', 'completed')`,
    );
    await queryRunner.query(`
      CREATE TABLE "sessions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "mentorId" uuid NOT NULL,
        "menteeId" uuid NOT NULL,
        "title" character varying(200) NOT NULL DEFAULT 'Mentoring session',
        "description" text,
        "scheduledStart" TIMESTAMP WITH TIME ZONE NOT NULL,
        "scheduledEnd" TIMESTAMP WITH TIME ZONE NOT NULL,
        "durationMinutes" integer NOT NULL,
        "timezone" character varying(64) NOT NULL DEFAULT 'UTC',
        "status" "sessions_status_enum" NOT NULL DEFAULT 'pending',
        "meetingUrl" character varying(2048),
        "notes" text,
        "price" numeric(10,2) NOT NULL DEFAULT '0',
        "cancelledById" uuid,
        "cancellationReason" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_sessions" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_sessions_time_range" CHECK ("scheduledEnd" > "scheduledStart"),
        CONSTRAINT "CHK_sessions_duration" CHECK ("durationMinutes" > 0),
        CONSTRAINT "CHK_sessions_price" CHECK ("price" >= 0),
        CONSTRAINT "FK_sessions_mentor" FOREIGN KEY ("mentorId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_sessions_mentee" FOREIGN KEY ("menteeId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_sessions_mentor_start" ON "sessions" ("mentorId", "scheduledStart")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sessions_mentee_start" ON "sessions" ("menteeId", "scheduledStart")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_sessions_status_start" ON "sessions" ("status", "scheduledStart")`,
    );

    await queryRunner.query(`
      CREATE TABLE "chat_messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sessionId" uuid NOT NULL,
        "senderId" uuid NOT NULL,
        "content" text NOT NULL,
        "attachmentUrl" character varying(2048),
        "isRead" boolean NOT NULL DEFAULT false,
        "readAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_chat_messages" PRIMARY KEY ("id"),
        CONSTRAINT "FK_chat_messages_session" FOREIGN KEY ("sessionId") REFERENCES "sessions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_chat_messages_sender" FOREIGN KEY ("senderId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_session_created" ON "chat_messages" ("sessionId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_chat_messages_sender" ON "chat_messages" ("senderId")`,
    );

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "type" character varying(64) NOT NULL,
        "title" character varying(200) NOT NULL,
        "body" text NOT NULL,
        "data" jsonb,
        "isRead" boolean NOT NULL DEFAULT false,
        "readAt" TIMESTAMP WITH TIME ZONE,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications" PRIMARY KEY ("id"),
        CONSTRAINT "FK_notifications_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user_created" ON "notifications" ("userId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_user_read" ON "notifications" ("userId", "isRead")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "notifications"`);
    await queryRunner.query(`DROP TABLE "chat_messages"`);
    await queryRunner.query(`DROP TABLE "sessions"`);
    await queryRunner.query(`DROP TYPE "sessions_status_enum"`);
  }
}
