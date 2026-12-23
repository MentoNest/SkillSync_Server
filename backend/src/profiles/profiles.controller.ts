import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { PartialType } from '@nestjs/swagger';
import { Throttle } from '../common/throttler/throttle.decorator';
import { ThrottlerGuard } from '../common/throttler/throttler.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MENTEE_ROLE, MENTOR_ROLE } from '../users/entities/role.entity';
import { CreateProfileDto } from './dto/create-profile.dto';
import { parseProfilePatch } from './dto/update-profile.dto';
import { ProfilesService } from './profiles.service';

export class UpdateMenteeProfileDto extends PartialType(CreateProfileDto) {}

@Controller({ path: 'user/profile', version: '1' })
@UseGuards(JwtAuthGuard, ThrottlerGuard, RolesGuard)
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Req() request: AuthenticatedRequest,
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: CreateProfileDto,
  ) {
    return this.profiles.create(request.user!.id, dto);
  }

  @Get('mentee')
  @Roles(MENTEE_ROLE)
  getMentee(@Req() request: AuthenticatedRequest) {
    return this.profiles.getMentee(request.user!.id);
  }

  @Get('mentor')
  @Roles(MENTOR_ROLE)
  getMentor(@Req() request: AuthenticatedRequest) {
    return this.profiles.getMentor(request.user!.id);
  }

  /**
   * Partial update of the caller's mentor/mentee profile. Owners may edit their
   * own profile; admins may pass `?userId=` to edit any profile. Rate limited to
   * 30 requests per hour per user.
   */
  @Patch(':type')
  @Throttle(30, 3600)
  @HttpCode(HttpStatus.OK)
  async updateProfile(
    @Req() request: AuthenticatedRequest,
    @Param('type') type: string,
    @Query('userId', new ParseUUIDPipe({ optional: true }))
    userId: string | undefined,
    @Body() body: unknown,
  ) {
    const { profileType, dto } = await parseProfilePatch(type, body);
    return this.profiles.updateProfile(request.user!, profileType, dto, userId);
  }

  @Put('mentee')
  @Roles(MENTEE_ROLE)
  updateMentee(
    @Req() request: AuthenticatedRequest,
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: UpdateMenteeProfileDto,
  ) {
    return this.profiles.updateMentee(request.user!.id, dto);
  }

  @Delete('mentee')
  @Roles(MENTEE_ROLE)
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteMentee(@Req() request: AuthenticatedRequest) {
    return this.profiles.deleteMentee(request.user!.id);
  }
}
