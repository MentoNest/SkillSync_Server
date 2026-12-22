import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '../auth/auth.types';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { MentorProfile } from '../profile/mentor-profile.entity';
import { CreateMentorProfileDto, UpdateMentorProfileDto } from './dto/mentor-profile.dto';
import { MentorProfileService } from './mentor-profile.service';

@ApiTags('Users')
@ApiBearerAuth('Bearer Auth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.MENTOR)
@Controller('users/me/mentor-profile')
export class MentorProfileController {
  constructor(private readonly mentorProfiles: MentorProfileService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create my mentor profile', operationId: 'createMyMentorProfile' })
  @ApiResponse({ status: HttpStatus.CREATED, type: MentorProfile })
  @ApiResponse({ status: HttpStatus.CONFLICT, type: ErrorResponseDto })
  create(
    @Body() dto: CreateMentorProfileDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MentorProfile> {
    return this.mentorProfiles.create(user.address, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Get my mentor profile', operationId: 'getMyMentorProfile' })
  @ApiResponse({ status: HttpStatus.OK, type: MentorProfile })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  findMine(@CurrentUser() user: AuthUser): Promise<MentorProfile> {
    return this.mentorProfiles.findMine(user.address);
  }

  @Patch()
  @ApiOperation({ summary: 'Update my mentor profile', operationId: 'updateMyMentorProfile' })
  @ApiResponse({ status: HttpStatus.OK, type: MentorProfile })
  @ApiResponse({ status: HttpStatus.NOT_FOUND, type: ErrorResponseDto })
  update(
    @Body() dto: UpdateMentorProfileDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MentorProfile> {
    return this.mentorProfiles.updateMine(user.address, dto);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete my mentor profile', operationId: 'deleteMyMentorProfile' })
  @ApiResponse({ status: HttpStatus.NO_CONTENT })
  async remove(@CurrentUser() user: AuthUser): Promise<void> {
    await this.mentorProfiles.removeMine(user.address);
  }
}