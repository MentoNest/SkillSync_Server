import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../common/auth/auth-user';
import { ChatService } from './chat.service';
import { ListMessagesDto, SendMessageDto } from './dto/chat.dto';

@Controller({ path: 'chat', version: '1' })
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('sessions/:sessionId/messages')
  list(
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query() query: ListMessagesDto,
  ) {
    return this.chat.listMessages(sessionId, user.id, {
      limit: query.limit,
      before: query.before,
      isAdmin: user.roles.includes('admin'),
    });
  }

  @Post('sessions/:sessionId/messages')
  send(
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: SendMessageDto,
  ) {
    return this.chat.sendMessage(
      sessionId,
      user.id,
      dto.content,
      dto.attachmentUrl,
      user.roles.includes('admin'),
    );
  }

  @Patch('sessions/:sessionId/read')
  markRead(
    @CurrentUser() user: AuthUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ) {
    return this.chat.markRead(sessionId, user.id, user.roles.includes('admin'));
  }
}
