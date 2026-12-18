import {
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { OptionalAuth } from '../auth/decorators/optional-auth.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedRequest } from '../common/auth/auth-user';
import { SearchUsersDto } from './dto/search-users.dto';
import { UsersSearchService } from './users-search.service';

@Controller({ path: 'users', version: '1' })
@UseGuards(JwtAuthGuard)
@OptionalAuth()
export class UsersController {
  constructor(private readonly search: UsersSearchService) {}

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
}
