import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ChatService } from './chat.service';

describe('ChatService', () => {
  let messagesRepository: any;
  let sessionsRepository: any;
  let notifications: any;
  let service: ChatService;

  const session = {
    id: 'session-1',
    mentorId: 'mentor-1',
    menteeId: 'mentee-1',
  };

  function queryBuilder(rows: unknown[] = []) {
    const chain: Record<string, jest.Mock> = {};
    for (const method of [
      'where',
      'andWhere',
      'orderBy',
      'take',
      'set',
      'update',
    ]) {
      chain[method] = jest.fn(() => chain);
    }
    chain.getMany = jest.fn().mockResolvedValue(rows);
    chain.execute = jest.fn().mockResolvedValue({ affected: 2 });
    return chain;
  }

  beforeEach(() => {
    messagesRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => ({ id: 'message-1', ...value })),
      createQueryBuilder: jest.fn(() => queryBuilder()),
    };
    sessionsRepository = { findOne: jest.fn().mockResolvedValue(session) };
    notifications = { create: jest.fn().mockResolvedValue({ id: 'notification-1' }) };
    service = new ChatService(messagesRepository, sessionsRepository, notifications);
  });

  it('allows session participants and admins but rejects outsiders', async () => {
    await expect(service.assertParticipant('session-1', 'mentor-1')).resolves.toBe(session);
    await expect(service.assertParticipant('session-1', 'admin-1', true)).resolves.toBe(session);
    await expect(service.assertParticipant('session-1', 'outsider')).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    sessionsRepository.findOne.mockResolvedValueOnce(null);
    await expect(service.assertParticipant('missing', 'mentor-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('persists trimmed messages and notifies the other participant', async () => {
    const message = await service.sendMessage(
      'session-1',
      'mentee-1',
      '  Hello mentor  ',
    );

    expect(message).toMatchObject({
      id: 'message-1',
      sessionId: 'session-1',
      senderId: 'mentee-1',
      content: 'Hello mentor',
    });
    expect(notifications.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'mentor-1',
        type: 'chat_message',
        data: { sessionId: 'session-1', messageId: 'message-1' },
      }),
    );
  });

  it('rejects blank messages', async () => {
    await expect(
      service.sendMessage('session-1', 'mentor-1', '   '),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists history in chronological order and reports whether more exist', async () => {
    const now = new Date();
    messagesRepository.createQueryBuilder.mockReturnValueOnce(
      queryBuilder([
        { id: 'm2', createdAt: now },
        { id: 'm1', createdAt: new Date(now.getTime() - 1000) },
      ]),
    );

    const result = await service.listMessages('session-1', 'mentor-1', { limit: 1 });

    expect(result.data.map((message: { id: string }) => message.id)).toEqual(['m1']);
    expect(result.meta).toMatchObject({ limit: 1, hasMore: true });
    expect(result.meta.nextCursor).toEqual(expect.any(Date));
  });

  it('marks unread messages from the other participant as read', async () => {
    await expect(service.markRead('session-1', 'mentor-1')).resolves.toEqual({
      updated: 2,
    });
  });
});
