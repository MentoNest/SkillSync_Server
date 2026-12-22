import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAvatarVariantUrls1797553000000 implements MigrationInterface {
  name = 'AddAvatarVariantUrls1797553000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "avatarThumbnailUrl" character varying(2048),
      ADD COLUMN IF NOT EXISTS "avatarSmallUrl" character varying(2048),
      ADD COLUMN IF NOT EXISTS "avatarMediumUrl" character varying(2048)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN IF EXISTS "avatarMediumUrl",
      DROP COLUMN IF EXISTS "avatarSmallUrl",
      DROP COLUMN IF EXISTS "avatarThumbnailUrl"
    `);
  }
}
