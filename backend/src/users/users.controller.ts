import { Controller, Get, Query, Req, ValidationPipe } from '@nestjs/common';
import { AuthenticatedRequest } from '../common/auth/auth-user';
import { SearchUsersDto } from './dto/search-users.dto';
import { UsersSearchService } from './users-search.service';

@Controller({ path: 'users', version: '1' })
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
    // Admins (identified by an upstream auth guard) also get email/wallet.
    return this.search.search(query, !!request.user?.roles.includes('admin'));
  }
}
