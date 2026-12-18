import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { ThrottlerModule } from '../common/throttler/throttler.module';
import { Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { ProfilesController } from './profiles.controller';
import { ProfilesService } from './profiles.service';

@Module({
  imports: [
    AuthModule,
    ThrottlerModule,
    TypeOrmModule.forFeature([User, Role, MentorProfile, MenteeProfile]),
  ],
  controllers: [ProfilesController],
  providers: [ProfilesService],
})
export class ProfilesModule {}
