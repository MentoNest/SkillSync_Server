import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';
import { AvatarService } from './avatar.service';

async function makeImage(width: number, height: number, format: 'png' | 'jpeg' | 'webp' = 'png') {
  let img = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  });
  if (format === 'png') return img.png().toBuffer();
  if (format === 'jpeg') return img.jpeg().toBuffer();
  return img.webp().toBuffer();
}

describe('AvatarService', () => {
  function setup(userOverrides: Record<string, unknown> = {}) {
    const user = {
      id: 'user-1',
      avatarUrl: null,
      avatarThumbnailUrl: null,
      avatarSmallUrl: null,
      avatarMediumUrl: null,
      ...userOverrides,
    };
    const users = {
      findOne: jest.fn().mockResolvedValue(user),
      save: jest.fn(async (entity: Record<string, unknown>) => entity),
    };
    const storage = {
      put: jest.fn(async (key: string) => ({ key, url: `https://cdn.test/${key}` })),
      delete: jest.fn(async () => undefined),
    };
    const audit = { record: jest.fn(async () => undefined) };
    return { service: new AvatarService(users as never, storage as never, audit as never), users, storage, audit, user };
  }

  const file = (buffer: Buffer, mimetype: string, size = buffer.length) =>
    ({ buffer, mimetype, size, originalname: 'avatar' }) as Express.Multer.File;

  it('rejects missing file', async () => {
    const { service } = setup();
    await expect(service.upload('user-1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects unsupported format', async () => {
    const { service } = setup();
    const buf = await makeImage(300, 300, 'png');
    await expect(service.upload('user-1', file(buf, 'image/gif'))).rejects.toThrow(/JPG, PNG, and WebP/);
  });

  it('rejects oversized file', async () => {
    const { service } = setup();
    const buf = await makeImage(300, 300, 'png');
    await expect(service.upload('user-1', file(buf, 'image/png', 6 * 1024 * 1024))).rejects.toThrow(/5MB/);
  });

  it('rejects small dimensions', async () => {
    const { service } = setup();
    const buf = await makeImage(100, 100, 'png');
    await expect(service.upload('user-1', file(buf, 'image/png'))).rejects.toThrow(/dimensions/);
  });

  it('uploads, optimizes, stores variants, saves urls, deletes old avatar', async () => {
    const { service, storage, users, audit } = setup({
      avatarUrl: 'http://localhost:3000/uploads/avatars/user-1/old/original.png',
      avatarThumbnailUrl: 'http://localhost:3000/uploads/avatars/user-1/old/thumbnail.png',
      avatarSmallUrl: 'http://localhost:3000/uploads/avatars/user-1/old/small.png',
      avatarMediumUrl: 'http://localhost:3000/uploads/avatars/user-1/old/medium.png',
    });
    const buf = await makeImage(800, 600, 'jpeg');

    const result = await service.upload('user-1', file(buf, 'image/jpeg'));

    expect(storage.put).toHaveBeenCalledTimes(4);
    const keys = storage.put.mock.calls.map((c: unknown[]) => c[0] as string);
    expect(keys.some((k) => k.includes('/original.jpg'))).toBe(true);
    expect(keys.some((k) => k.includes('/thumbnail.jpg'))).toBe(true);
    expect(keys.some((k) => k.includes('/small.jpg'))).toBe(true);
    expect(keys.some((k) => k.includes('/medium.jpg'))).toBe(true);

    // progressive jpeg output
    const originalBuffer = storage.put.mock.calls.find((c: unknown[]) => (c[0] as string).includes('/original.jpg'))?.[1] as Buffer;
    const meta = await sharp(originalBuffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(800);

    const thumbBuffer = storage.put.mock.calls.find((c: unknown[]) => (c[0] as string).includes('/thumbnail.jpg'))?.[1] as Buffer;
    const thumbMeta = await sharp(thumbBuffer).metadata();
    expect(thumbMeta.width).toBe(64);
    expect(thumbMeta.height).toBe(64);

    expect(storage.delete).toHaveBeenCalledWith('avatars/user-1/old/original.png');
    expect(storage.delete).toHaveBeenCalledWith('avatars/user-1/old/thumbnail.png');
    expect(users.save).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'user.avatar_updated' }));
    expect(result.avatarUrl).toContain('https://cdn.test/avatars/user-1/');
    expect(result.avatarThumbnailUrl).toContain('/thumbnail.jpg');
  });
});
