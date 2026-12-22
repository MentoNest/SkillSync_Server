import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { AuthUser, CurrentUser } from '../../common/auth/auth-user';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { SuspendUserDto } from './suspension.dto';
import { SuspensionService } from './suspension.service';

/** Authenticated with the JWT guard; admin routes also require the `admin` role. */
@Controller({ path: 'admin/users', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class SuspensionController {
  constructor(private readonly suspensions: SuspensionService) {}

  @Post(':userId/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }))
    dto: SuspendUserDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.suspensions.suspend(userId, admin.id, dto);
  }

  @Post(':userId/unsuspend')
  @HttpCode(HttpStatus.OK)
  unsuspend(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.suspensions.unsuspend(userId, admin.id);
  }

  @Get('suspended')
  listSuspended() {
    return this.suspensions.listCurrentlySuspended();
  }
}
