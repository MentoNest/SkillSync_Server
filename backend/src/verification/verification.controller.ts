import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentUser, AuthUser } from '../common/auth/auth-user';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequestVerificationDto, VerifyMentorDto } from './dto/verification.dto';
import { VerificationService } from './verification.service';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/**
 * Authenticated with the JWT guard; admin routes also require the `admin` role.
 */
@Controller({ version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  @Post('admin/mentors/:mentorId/verify')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  verify(
    @Param('mentorId', ParseUUIDPipe) mentorId: string,
    @Body(pipe) dto: VerifyMentorDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.verification.verify(mentorId, admin.id, dto);
  }

  @Delete('admin/mentors/:mentorId/verify')
  @Roles('admin')
  revoke(
    @Param('mentorId', ParseUUIDPipe) mentorId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.verification.revoke(mentorId, admin.id);
  }

  @Get('admin/mentors/verification-requests')
  @Roles('admin')
  pending() {
    return this.verification.listPending();
  }

  @Post('user/verification-request')
  @Roles('mentor')
  request(
    @Body(pipe) dto: RequestVerificationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.verification.requestVerification(user.id, dto);
  }
}
