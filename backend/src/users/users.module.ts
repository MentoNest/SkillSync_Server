import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { CompletenessController } from '../profiles/completeness/completeness.controller';
import { ProfileCompletenessService } from '../profiles/completeness/completeness.service';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { Role } from './entities/role.entity';
import { User } from './entities/user.entity';
import { ActiveUserGuard } from './status/active-user.guard';
import { SessionInvalidationService } from './status/session-invalidation.service';
import { UserStatusController } from './status/user-status.controller';
import { UserStatusService } from './status/user-status.service';
import { SuspensionNotificationService } from './suspension/notification.service';
import { SuspensionController } from './suspension/suspension.controller';
import { SuspensionService } from './suspension/suspension.service';
import { UserSuspension } from './suspension/user-suspension.entity';
import { ProfileIdentifierPipe } from './username/profile-identifier.pipe';
import { UsernameController } from './username/username.controller';
import { UsernameService } from './username/username.service';
import { UsersController } from './users.controller';
import { UsersSearchService } from './users-search.service';
import { UserService } from './users.service';
import { AvatarController } from './avatar/avatar.controller';
import { AvatarService } from './avatar/avatar.service';
import { AVATAR_STORAGE, createAvatarStorage } from './avatar/avatar.storage';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([
      User,
      Role,
      UserSuspension,
      MentorProfile,
      MenteeProfile,
    ]),
  ],
  controllers: [
    UsersController,
    UserStatusController,
    SuspensionController,
    UsernameController,
    CompletenessController,
    AvatarController,
  ],
  providers: [
    UsersSearchService,
    UserService,
    SessionInvalidationService,
    ActiveUserGuard,
    UserStatusService,
    SuspensionNotificationService,
    SuspensionService,
    UsernameService,
    ProfileIdentifierPipe,
    ProfileCompletenessService,
    AvatarService,
    { provide: AVATAR_STORAGE, useFactory: createAvatarStorage },
  ],
  exports: [
    UserService,
    ActiveUserGuard,
    SessionInvalidationService,
    SuspensionService,
    UsernameService,
    ProfileIdentifierPipe,
    ProfileCompletenessService,
    AvatarService,
    { provide: AVATAR_STORAGE, useFactory: createAvatarStorage },
  ],
})
export class UsersModule {}
