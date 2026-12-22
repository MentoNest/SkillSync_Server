import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import sharp from 'sharp';
import { Repository } from 'typeorm';
import { AuditService } from '../../audit/audit.service';
import { UserResponseDto } from '../dto/user-response.dto';
import { User } from '../entities/user.entity';
import { AVATAR_STORAGE } from './avatar.storage';
import type { AvatarStorage } from './avatar.storage';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED = new Map<string, { ext: string; contentType: string }>([
  ['image/jpeg', { ext: 'jpg', contentType: 'image/jpeg' }],
  ['image/png', { ext: 'png', contentType: 'image/png' }],
  ['image/webp', { ext: 'webp', contentType: 'image/webp' }],
]);

const SIZES = {
  thumbnail: 64,
  small: 200,
  medium: 400,
} as const;

type UploadFile = { buffer: Buffer; mimetype: string; size: number; originalname: string };

@Injectable()
export class AvatarService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(AVATAR_STORAGE) private readonly storage: AvatarStorage,
    private readonly audit: AuditService,
  ) {}

  async upload(userId: string, file?: UploadFile): Promise<UserResponseDto> {
    if (!file) {
      throw new BadRequestException({
        message: 'Avatar file is required',
        code: 'validation_failed',
        error: 'Bad Request',
      });
    }
    if (file.size > MAX_SIZE_BYTES) {
      throw new BadRequestException({
        message: 'Avatar must be 5MB or smaller',
        code: 'validation_failed',
        error: 'Bad Request',
      });
    }
    const format = ALLOWED.get(file.mimetype);
    if (!format) {
      throw new BadRequestException({
        message: 'Only JPG, PNG, and WebP images are supported',
        code: 'validation_failed',
        error: 'Bad Request',
      });
    }

    const image = sharp(file.buffer, { failOn: 'none' }).rotate();
    const meta = await image.metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const detected = (meta.format as string | undefined) === 'jpg' ? 'jpeg' : meta.format;
    if (!detected || !ALLOWED.has(`image/${detected}`)) {
      throw new BadRequestException({
        message: 'Only JPG, PNG, and WebP images are supported',
        code: 'validation_failed',
        error: 'Bad Request',
      });
    }
    if (width < 200 || height < 200 || width > 2000 || height > 2000) {
      throw new BadRequestException({
        message: 'Avatar dimensions must be between 200x200 and 2000x2000 pixels',
        code: 'validation_failed',
        error: 'Bad Request',
      });
    }

    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new BadRequestException('User not found');

    const keyBase = `avatars/${userId}/${randomUUID()}`;
    const originalBuffer = await this.render(image.clone(), format.contentType, null);
    const thumbBuffer = await this.render(image.clone(), format.contentType, SIZES.thumbnail);
    const smallBuffer = await this.render(image.clone(), format.contentType, SIZES.small);
    const mediumBuffer = await this.render(image.clone(), format.contentType, SIZES.medium);

    const [original, thumbnail, small, medium] = await Promise.all([
      this.storage.put(`${keyBase}/original.${format.ext}`, originalBuffer, format.contentType),
      this.storage.put(`${keyBase}/thumbnail.${format.ext}`, thumbBuffer, format.contentType),
      this.storage.put(`${keyBase}/small.${format.ext}`, smallBuffer, format.contentType),
      this.storage.put(`${keyBase}/medium.${format.ext}`, mediumBuffer, format.contentType),
    ]);

    const oldKeys = this.extractKeys(user);
    user.avatarUrl = original.url;
    user.avatarThumbnailUrl = thumbnail.url;
    user.avatarSmallUrl = small.url;
    user.avatarMediumUrl = medium.url;
    const saved = await this.users.save(user);

    await Promise.all(oldKeys.map((key) => this.storage.delete(key)));
    await this.audit.record({
      action: 'user.avatar_updated',
      actorId: userId,
      targetId: userId,
      metadata: { avatarUrl: original.url },
    });

    return UserResponseDto.from(saved);
  }

  private async render(
    image: sharp.Sharp,
    contentType: string,
    size: number | null,
  ): Promise<Buffer> {
    let pipeline = image;
    if (size) {
      pipeline = pipeline.resize(size, size, { fit: 'cover', position: 'centre' });
    }
    if (contentType === 'image/jpeg') {
      return pipeline.jpeg({ quality: 80, progressive: true, mozjpeg: true }).toBuffer();
    }
    if (contentType === 'image/png') {
      return pipeline.png({ quality: 80, progressive: true, compressionLevel: 9 }).toBuffer();
    }
    return pipeline.webp({ quality: 80 }).toBuffer();
  }

  private extractKeys(user: User): string[] {
    const urls = [user.avatarUrl, user.avatarThumbnailUrl, user.avatarSmallUrl, user.avatarMediumUrl]
      .filter((v): v is string => typeof v === 'string' && v.length > 0);
    const keys: string[] = [];
    for (const url of urls) {
      const key = this.keyFromUrl(url);
      if (key) keys.push(key);
    }
    return keys;
  }

  private keyFromUrl(url: string): string | null {
    const marker = '/uploads/';
    const idx = url.indexOf(marker);
    if (idx >= 0) return url.slice(idx + marker.length);
    // S3/public URL form: .../<key> where key starts with avatars/
    const avatarsIdx = url.indexOf('avatars/');
    if (avatarsIdx >= 0) return url.slice(avatarsIdx);
    return null;
  }
}
