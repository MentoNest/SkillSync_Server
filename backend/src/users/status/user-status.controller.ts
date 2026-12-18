import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { IsEnum } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/auth/auth-user';
import { Roles, RolesGuard } from '../../common/auth/roles.guard';
import { UserStatus } from '../enums/user-status.enum';
import { UserStatusService } from './user-status.service';

export class ChangeStatusDto {
  @IsEnum(UserStatus)
  status: UserStatus;
}

/** Expects an upstream JWT guard to populate `req.user`. */
@Controller({ path: 'admin/users', version: '1' })
@UseGuards(RolesGuard)
export class UserStatusController {
  constructor(private readonly statuses: UserStatusService) {}

  @Patch(':userId/status')
  @Roles('admin')
  change(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: ChangeStatusDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.statuses.changeStatus(userId, dto.status, admin.id);
  }
}
