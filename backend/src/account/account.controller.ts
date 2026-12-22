import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ProfileHistoryService } from '../profiles/profile-history.service';
import { AccountService } from './account.service';

/** Authenticated with the JWT guard; admin routes also require the `admin` role. */
@Controller({ version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly profileHistory: ProfileHistoryService,
  ) {}

  @Delete('user/account')
  softDelete(@CurrentUser() user: AuthUser) {
    return this.accounts.softDelete(user.id);
  }

  @Post('user/account/restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  async restore(@CurrentUser() user: AuthUser) {
    await this.accounts.restore(user.id);
  }

  @Get('admin/users/deleted')
  @Roles('admin')
  listDeleted() {
    return this.accounts.listDeleted();
  }

  @Post('admin/users/:userId/restore')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async adminRestore(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    await this.accounts.restore(userId, admin.id);
  }

  @Delete('admin/users/:userId/permanent')
  @Roles('admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  async permanentlyDelete(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    await this.accounts.permanentlyDelete(userId, admin.id);
  }

  @Get('admin/users/:userId/profile-history')
  @Roles('admin')
  profileHistoryForUser(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.profileHistory.findForUser(userId);
  }
}
