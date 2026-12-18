import { Body, Controller, Get, Patch, Query, ValidationPipe } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../../common/auth/auth-user';
import { ChangeUsernameDto, UsernameAvailabilityQuery } from './username.dto';
import { UsernameService } from './username.service';

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });

@Controller({ path: 'user/username', version: '1' })
export class UsernameController {
  constructor(private readonly usernames: UsernameService) {}

  @Get('available')
  available(@Query(pipe) query: UsernameAvailabilityQuery) {
    return this.usernames.isAvailable(query.username);
  }

  /** Expects an upstream JWT guard to populate `req.user`. */
  @Patch()
  change(@Body(pipe) dto: ChangeUsernameDto, @CurrentUser() user: AuthUser) {
    return this.usernames.change(user.id, dto.username);
  }
}
