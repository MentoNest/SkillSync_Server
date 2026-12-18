import { Module } from '@nestjs/common';
import { ThrottlerModule as NestThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ThrottlerModule } from '../common/throttler/throttler.module';
import { Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfilesController } from './profiles.controller';
import { ProfilesService } from './profiles.service';
import { PublicProfilesController } from './public-profiles.controller';
import { PublicProfilesService } from './public-profiles.service';

@Module({
  imports: [
    AuthModule,
    // Redis sliding-window limiter, applied per route with @Throttle / ThrottlerGuard.
    ThrottlerModule,
    // 100 requests per minute per IP on the public profile route.
    NestThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    TypeOrmModule.forFeature([User, Role, MentorProfile, MenteeProfile]),
  ],
  controllers: [ProfilesController, PublicProfilesController],
  providers: [ProfilesService, PublicProfilesService],
  exports: [PublicProfilesService],
})
export class ProfilesModule {}
