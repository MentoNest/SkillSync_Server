import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule as NestThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ThrottlerModule } from '../common/throttler/throttler.module';
import { Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfileHistory } from './entities/profile-history.entity';
import { ProfileHistoryContext } from './profile-history-context';
import { ProfileHistoryInterceptor } from './profile-history.interceptor';
import { ProfileHistoryService } from './profile-history.service';
import { ProfileHistorySubscriber } from './profile-history.subscriber';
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
    TypeOrmModule.forFeature([
      User,
      Role,
      MentorProfile,
      MenteeProfile,
      ProfileHistory,
    ]),
  ],
  controllers: [ProfilesController, PublicProfilesController],
  providers: [
    ProfilesService,
    PublicProfilesService,
    ProfileHistoryService,
    ProfileHistoryContext,
    ProfileHistorySubscriber,
    { provide: APP_INTERCEPTOR, useClass: ProfileHistoryInterceptor },
  ],
  exports: [PublicProfilesService, ProfileHistoryService],
})
export class ProfilesModule {}
