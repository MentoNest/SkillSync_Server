import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'fs';
import { dirname, join } from 'path';

export interface StoredFile {
  key: string;
  url: string;
}

export interface AvatarStorage {
  put(key: string, body: Buffer, contentType: string): Promise<StoredFile>;
  delete(key: string): Promise<void>;
}

@Injectable()
export class LocalAvatarStorage implements AvatarStorage {
  private readonly root = join(process.cwd(), 'uploads');
  private readonly baseUrl = process.env.APP_PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`;

  async put(key: string, body: Buffer): Promise<StoredFile> {
    const filePath = join(this.root, key);
    await fs.mkdir(dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, body);
    return { key, url: `${this.baseUrl}/uploads/${key}` };
  }

  async delete(key: string): Promise<void> {
    try {
      await fs.unlink(join(this.root, key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
}

@Injectable()
export class S3AvatarStorage implements AvatarStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly baseUrl: string;
  private readonly logger = new Logger(S3AvatarStorage.name);

  constructor() {
    this.bucket = process.env.AWS_S3_BUCKET as string;
    const region = process.env.AWS_REGION ?? 'us-east-1';
    this.client = new S3Client({
      region,
      endpoint: process.env.AWS_S3_ENDPOINT || undefined,
      forcePathStyle: process.env.AWS_S3_FORCE_PATH_STYLE === 'true',
      credentials:
        process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.AWS_ACCESS_KEY_ID,
              secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
    this.baseUrl =
      process.env.AWS_S3_PUBLIC_BASE_URL ??
      (process.env.AWS_S3_ENDPOINT
        ? `${process.env.AWS_S3_ENDPOINT.replace(/\/$/, '')}/${this.bucket}`
        : `https://${this.bucket}.s3.${region}.amazonaws.com`);
  }

  async put(key: string, body: Buffer, contentType: string): Promise<StoredFile> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
    this.logger.debug(`Uploaded avatar object ${key}`);
    return { key, url: `${this.baseUrl}/${key}` };
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error) {
      this.logger.warn(`Failed to delete avatar object ${key}: ${(error as Error).message}`);
    }
  }
}

export const AVATAR_STORAGE = Symbol('AVATAR_STORAGE');

export function createAvatarStorage(): AvatarStorage {
  if (process.env.AVATAR_STORAGE === 's3' || process.env.AWS_S3_BUCKET) {
    return new S3AvatarStorage();
  }
  return new LocalAvatarStorage();
}
