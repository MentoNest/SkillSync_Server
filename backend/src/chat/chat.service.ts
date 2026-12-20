import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationsService } from '../notifications/notifications.service';
import { Session } from '../sessions/entities/session.entity';
import { ChatMessage } from './entities/chat-message.entity';

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(ChatMessage)
    private readonly messages: Repository<ChatMessage>,
    @InjectRepository(Session)
    private readonly sessions: Repository<Session>,
    private readonly notifications: NotificationsService,
  ) {}

  async assertParticipant(
    sessionId: string,
    userId: string,
    isAdmin = false,
  ): Promise<Session> {
    const session = await this.sessions.findOne({ where: { id: sessionId } });
    if (!session) throw new NotFoundException('Session not found');
    if (
      !isAdmin &&
      session.mentorId !== userId &&
      session.menteeId !== userId
    ) {
      throw new ForbiddenException('You are not a participant in this session');
    }
    return session;
  }

  async listMessages(
    sessionId: string,
    userId: string,
    options: { limit?: number; before?: string; isAdmin?: boolean } = {},
  ) {
    await this.assertParticipant(sessionId, userId, options.isAdmin);
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 50)));
    const builder = this.messages
      .createQueryBuilder('message')
      .where('message.sessionId = :sessionId', { sessionId })
      .orderBy('message.createdAt', 'DESC')
      .take(limit + 1);

    if (options.before) {
      const before = new Date(options.before);
      if (Number.isNaN(before.getTime())) {
        throw new BadRequestException('before must be a valid ISO 8601 date');
      }
      builder.andWhere('message.createdAt < :before', { before });
    }

    const rows = await builder.getMany();
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit).reverse();
    return {
      data,
      meta: {
        limit,
        hasMore,
        nextCursor: hasMore ? data[0]?.createdAt ?? null : null,
      },
    };
  }

  async sendMessage(
    sessionId: string,
    senderId: string,
    content: string,
    attachmentUrl?: string,
    isAdmin = false,
  ): Promise<ChatMessage> {
    const session = await this.assertParticipant(sessionId, senderId, isAdmin);
    const trimmed = content?.trim();
    if (!trimmed) throw new BadRequestException('Message content cannot be empty');

    const message = await this.messages.save(
      this.messages.create({
        sessionId,
        senderId,
        content: trimmed,
        attachmentUrl: attachmentUrl ?? null,
      }),
    );

    const recipientId =
      session.mentorId === senderId ? session.menteeId : session.mentorId;
    if (recipientId !== senderId) {
      await this.notifications.create({
        userId: recipientId,
        type: 'chat_message',
        title: 'New message',
        body: trimmed.slice(0, 200),
        data: { sessionId, messageId: message.id },
      });
    }
    return message;
  }

  async markRead(
    sessionId: string,
    userId: string,
    isAdmin = false,
  ): Promise<{ updated: number }> {
    await this.assertParticipant(sessionId, userId, isAdmin);
    const result = await this.messages
      .createQueryBuilder()
      .update(ChatMessage)
      .set({ isRead: true, readAt: new Date() })
      .where('sessionId = :sessionId', { sessionId })
      .andWhere('senderId != :userId', { userId })
      .andWhere('isRead = false')
      .execute();
    return { updated: result.affected ?? 0 };
  }
}
