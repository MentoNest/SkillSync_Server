import {
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../common/auth/auth-user';
import type { AuthUser } from '../../common/auth/auth-user';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ActiveUserGuard } from '../status/active-user.guard';
import { AvatarService } from './avatar.service';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;

type AvatarFile = { buffer: Buffer; mimetype: string; size: number; originalname: string };

@ApiTags('User Profile')
@Controller({ path: 'user', version: '1' })
export class AvatarController {
  constructor(private readonly avatar: AvatarService) {}

  @Post('avatar')
  @UseGuards(JwtAuthGuard, ActiveUserGuard)
  @ApiBearerAuth('Bearer Auth')
  @ApiOperation({ summary: 'Upload profile avatar' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_SIZE_BYTES, files: 1 },
    }),
  )
  uploadAvatar(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: AvatarFile,
  ) {
    return this.avatar.upload(user.id, file);
  }
}
