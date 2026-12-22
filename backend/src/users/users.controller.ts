import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { OptionalAuth } from '../auth/decorators/optional-auth.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  AuthUser,
  AuthenticatedRequest,
  CurrentUser,
} from '../common/auth/auth-user';
import { SearchUsersDto } from './dto/search-users.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { ActiveUserGuard } from './status/active-user.guard';
import { UsersSearchService } from './users-search.service';
import { UserService } from './users.service';

/**
 * User-facing operations. Discovery search is public (optional auth); the
 * `/users/me` routes require an active authenticated account.
 */
@Controller({ path: 'users', version: '1' })
@UseGuards(JwtAuthGuard)
@OptionalAuth()
export class UsersController {
  constructor(
    private readonly search: UsersSearchService,
    private readonly users: UserService,
  ) {}

  @Get()
  find(
    @Query(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    query: SearchUsersDto,
    @Req() request: AuthenticatedRequest,
  ) {
    // Anonymous callers are allowed; admins also get email/wallet.
    return this.search.search(query, !!request.user?.roles.includes('admin'));
  }

  @Get('me')
  @UseGuards(ActiveUserGuard)
  getProfile(@CurrentUser() user: AuthUser) {
    return this.users.getProfile(user.id);
  }

  @Patch('me')
  @UseGuards(ActiveUserGuard)
  updateProfile(
    @Body(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    )
    dto: UpdateUserDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.users.updateProfile(user.id, dto);
  }

  @Delete('me')
  @UseGuards(ActiveUserGuard)
  @HttpCode(HttpStatus.OK)
  deleteProfile(@CurrentUser() user: AuthUser) {
    return this.users.softDelete(user.id);
  }
}
