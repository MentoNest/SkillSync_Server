import { NotFoundException } from '@nestjs/common';
import { UpdateUserDto } from './dto/update-user.dto';
import { UserStatus } from './enums/user-status.enum';
import { UserService } from './users.service';

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    walletAddress: `G${'A'.repeat(55)}`,
    email: 'ada@example.com',
    username: 'ada',
    displayName: 'Ada',
    avatarUrl: null,
    timezone: null,
    locale: null,
    status: UserStatus.Active,
    role: 'user',
    roles: [],
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    lastLoginAt: null,
    ...overrides,
  };
}

function setup(user: Record<string, unknown> | null = makeUser()) {
  const users = {
    findOne: jest.fn().mockResolvedValue(user),
    create: jest.fn((data: Record<string, unknown>) => ({
      id: 'user-1',
      ...data,
    })),
    save: jest.fn((entity: Record<string, unknown>) =>
      Promise.resolve({ ...entity, updatedAt: new Date() }),
    ),
    softDelete: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new UserService(users as never, audit as never);
  return { service, users, audit };
}

describe('UserService', () => {
  describe('findByIdOrFail', () => {
    it('returns the user when found', async () => {
      const { service } = setup();
      await expect(service.findByIdOrFail('user-1')).resolves.toMatchObject({
        id: 'user-1',
      });
    });

    it('throws NotFoundException when missing', async () => {
      const { service } = setup(null);
      await expect(service.findByIdOrFail('missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('create', () => {
    it('lowercases the username and applies the default status', async () => {
      const { service, users } = setup();
      await service.create({
        walletAddress: `G${'A'.repeat(55)}`,
        username: 'Ada_Lovelace',
      });

      expect(users.create).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'ada_lovelace',
          status: UserStatus.Active,
        }),
      );
      expect(users.save).toHaveBeenCalled();
    });
  });

  describe('getProfile', () => {
    it('maps the entity to a public response DTO', async () => {
      const { service } = setup(
        makeUser({ roles: [{ name: 'mentor' }, { name: 'mentee' }] }),
      );
      const profile = await service.getProfile('user-1');
      expect(profile).toMatchObject({
        id: 'user-1',
        email: 'ada@example.com',
        roles: ['mentor', 'mentee'],
      });
    });
  });

  describe('updateProfile', () => {
    it('persists changes and records an audit entry', async () => {
      const { service, users, audit } = setup();
      const dto: UpdateUserDto = {
        displayName: 'Ada L.',
        avatarUrl: 'https://cdn.example.com/avatar.png',
      };

      const result = await service.updateProfile('user-1', dto);

      expect(result.displayName).toBe('Ada L.');
      expect(result.avatarUrl).toBe('https://cdn.example.com/avatar.png');
      expect(users.save).toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'user.profile_updated',
          actorId: 'user-1',
          targetId: 'user-1',
        }),
      );
    });

    it('skips persistence when nothing changed', async () => {
      const { service, users, audit } = setup();
      await service.updateProfile('user-1', { displayName: 'Ada' });
      expect(users.save).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  describe('softDelete', () => {
    it('marks the account deleted, soft deletes it and audits', async () => {
      const { service, users, audit } = setup();
      const result = await service.softDelete('user-1');

      expect(result.status).toBe(UserStatus.Deleted);
      expect(users.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: UserStatus.Deleted }),
      );
      expect(users.softDelete).toHaveBeenCalledWith({ id: 'user-1' });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'user.deleted', targetId: 'user-1' }),
      );
    });
  });
});
