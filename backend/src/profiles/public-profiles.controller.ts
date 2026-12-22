import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AcceptTimezone } from '../common/timezone/timezone.decorator';
import { PublicProfilesService } from './public-profiles.service';

/** Public, unauthenticated, read-only. Rate limited per IP by the throttler. */
@Controller({ path: 'profiles', version: '1' })
@UseGuards(ThrottlerGuard)
export class PublicProfilesController {
  constructor(private readonly profiles: PublicProfilesService) {}

  @Get(':userId')
  get(
    @Param('userId', ParseUUIDPipe) userId: string,
    @AcceptTimezone() acceptTimezone?: string,
  ) {
    return this.profiles.get(userId, acceptTimezone);
  }
}
