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
import { Roles, RolesGuard } from '../common/auth/roles.guard';
import { AccountService } from './account.service';

/** Expects an upstream auth guard to populate `req.user`. */
@Controller({ version: '1' })
@UseGuards(RolesGuard)
export class AccountController {
  constructor(private readonly accounts: AccountService) {}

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
}
