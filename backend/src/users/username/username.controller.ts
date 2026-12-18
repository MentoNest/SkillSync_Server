import {
  Body,
  Controller,
  Get,
  Patch,
  Query,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { ActiveUserGuard } from '../status/active-user.guard';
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

  @Patch()
  @UseGuards(JwtAuthGuard, ActiveUserGuard)
  change(@Body(pipe) dto: ChangeUsernameDto, @CurrentUser() user: AuthUser) {
    return this.usernames.change(user.id, dto.username);
  }
}
