import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { PublicProfilesController } from './public-profiles.controller';
import { PublicProfilesService } from './public-profiles.service';

@Module({
  imports: [
    // 100 requests per minute per IP on the public profile route.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    TypeOrmModule.forFeature([User, MentorProfile, MenteeProfile]),
  ],
  controllers: [PublicProfilesController],
  providers: [PublicProfilesService],
  exports: [PublicProfilesService],
})
export class ProfilesModule {}
