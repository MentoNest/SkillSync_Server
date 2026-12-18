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
import { Roles, RolesGuard } from '../common/auth/roles.guard';
import { RequestVerificationDto, VerifyMentorDto } from './dto/verification.dto';
import { VerificationService } from './verification.service';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/**
 * Admin routes require the `admin` role. They expect an upstream auth guard
 * (JWT) to populate `req.user`; without one every call is rejected.
 */
@Controller({ version: '1' })
@UseGuards(RolesGuard)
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
