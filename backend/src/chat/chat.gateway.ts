import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import type { Server, Socket } from 'socket.io';
import { ChatService } from './chat.service';

interface SocketUser {
  id: string;
  roles: string[];
}

@WebSocketGateway({
  namespace: '/chat',
  cors: {
    origin: process.env.CORS_ORIGINS
      ? process.env.CORS_ORIGINS.split(',').map((origin) => origin.trim())
      : true,
    credentials: true,
  },
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  server: Server;

  constructor(
    private readonly jwt: JwtService,
    private readonly chat: ChatService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) throw new Error('Missing token');
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        type?: string;
        roles?: string[];
      }>(token);
      if (payload.type && payload.type !== 'access') {
        throw new Error('Expected an access token');
      }
      const user: SocketUser = {
        id: payload.sub,
        roles: payload.roles ?? [],
      };
      client.data.user = user;
      await client.join(`user:${user.id}`);
    } catch {
      client.emit('unauthorized', { message: 'Invalid or missing access token' });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: Socket): void {
    const user = client.data.user as SocketUser | undefined;
    if (user) this.logger.debug(`Chat socket disconnected for user ${user.id}`);
  }

  @SubscribeMessage('join_session')
  async joinSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string },
  ) {
    const user = this.requireUser(client);
    await this.chat.assertParticipant(
      body.sessionId,
      user.id,
      user.roles.includes('admin'),
    );
    await client.join(`session:${body.sessionId}`);
    return { event: 'joined_session', data: { sessionId: body.sessionId } };
  }

  @SubscribeMessage('leave_session')
  async leaveSession(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string },
  ) {
    this.requireUser(client);
    await client.leave(`session:${body.sessionId}`);
    return { event: 'left_session', data: { sessionId: body.sessionId } };
  }

  @SubscribeMessage('send_message')
  async sendMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: { sessionId: string; content: string; attachmentUrl?: string },
  ) {
    const user = this.requireUser(client);
    const message = await this.chat.sendMessage(
      body.sessionId,
      user.id,
      body.content,
      body.attachmentUrl,
      user.roles.includes('admin'),
    );
    this.server
      .to(`session:${body.sessionId}`)
      .emit('new_message', message);
    return { event: 'message_sent', data: message };
  }

  @SubscribeMessage('typing')
  typing(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string; isTyping?: boolean },
  ) {
    const user = this.requireUser(client);
    client.to(`session:${body.sessionId}`).emit('typing', {
      sessionId: body.sessionId,
      userId: user.id,
      isTyping: body.isTyping !== false,
    });
    return { event: 'typing_sent', data: { sessionId: body.sessionId } };
  }

  @SubscribeMessage('mark_read')
  async markRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { sessionId: string },
  ) {
    const user = this.requireUser(client);
    const result = await this.chat.markRead(
      body.sessionId,
      user.id,
      user.roles.includes('admin'),
    );
    this.server.to(`session:${body.sessionId}`).emit('messages_read', {
      sessionId: body.sessionId,
      userId: user.id,
    });
    return {
      event: 'messages_marked_read',
      data: { sessionId: body.sessionId, updated: result.updated },
    };
  }

  private requireUser(client: Socket): SocketUser {
    const user = client.data.user as SocketUser | undefined;
    if (!user) throw new Error('Unauthenticated socket');
    return user;
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token as string | undefined;
    if (authToken) return authToken.replace(/^Bearer\s+/i, '');
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string') return header.replace(/^Bearer\s+/i, '');
    return null;
  }
}
