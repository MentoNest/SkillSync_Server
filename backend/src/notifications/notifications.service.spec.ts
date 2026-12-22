import { NotFoundException } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const repository = {
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => ({ id: 'n-1', ...value })),
    findOne: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const service = new NotificationsService(repository as never);

  beforeEach(() => jest.clearAllMocks());

  it('creates a notification with normalized defaults', async () => {
    await expect(
      service.create({
        userId: 'user-1',
        type: 'session_booked',
        title: 'New session request',
        body: 'A mentee booked a session.',
      }),
    ).resolves.toMatchObject({ id: 'n-1', userId: 'user-1' });
    expect(repository.create).toHaveBeenCalledWith({
      userId: 'user-1',
      type: 'session_booked',
      title: 'New session request',
      body: 'A mentee booked a session.',
      data: null,
    });
  });

  it('lists a user notifications with pagination and optional unread filter', async () => {
    const builder = {
      where: jest.fn(() => builder),
      orderBy: jest.fn(() => builder),
      skip: jest.fn(() => builder),
      take: jest.fn(() => builder),
      andWhere: jest.fn(() => builder),
      getManyAndCount: jest.fn().mockResolvedValue([[{ id: 'n-1' }], 21]),
    };
    repository.createQueryBuilder.mockReturnValue(builder);

    const result = await service.list('user-1', { page: 2, limit: 10, unreadOnly: 'true' });

    expect(result.meta).toEqual({
      page: 2,
      limit: 10,
      total: 21,
      totalPages: 3,
      hasNext: true,
      hasPrev: true,
    });
    expect(builder.skip).toHaveBeenCalledWith(10);
    expect(builder.andWhere).toHaveBeenCalledWith('notification.isRead = false');
  });

  it('marks an owned notification as read once', async () => {
    const notification = { id: 'n-1', userId: 'user-1', isRead: false, readAt: null };
    repository.findOne.mockResolvedValue(notification);

    const result = await service.markRead('user-1', 'n-1');

    expect(result.isRead).toBe(true);
    expect(result.readAt).toBeInstanceOf(Date);
    expect(repository.save).toHaveBeenCalledWith(notification);
  });

  it('rejects marking another user notification', async () => {
    repository.findOne.mockResolvedValue(null);
    await expect(service.markRead('user-1', 'n-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('marks all unread notifications and removes owned notifications', async () => {
    repository.update.mockResolvedValue({ affected: 4 });
    repository.delete.mockResolvedValue({ affected: 1 });

    await expect(service.markAllRead('user-1')).resolves.toEqual({ updated: 4 });
    await expect(service.remove('user-1', 'n-1')).resolves.toEqual({ deleted: true });
    repository.delete.mockResolvedValue({ affected: 0 });
    await expect(service.remove('user-1', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
