import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MenteeProfile } from '../profiles/entities/mentee-profile.entity';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { CompletenessController } from '../profiles/completeness/completeness.controller';
import { ProfileCompletenessService } from '../profiles/completeness/completeness.service';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Role,
      UserSuspension,
      MentorProfile,
      MenteeProfile,
    ]),
  ],
  controllers: [
    UserStatusController,
    SuspensionController,
    UsernameController,
    CompletenessController,
  ],
  providers: [
    SessionInvalidationService,
    ActiveUserGuard,
    UserStatusService,
    SuspensionNotificationService,
    SuspensionService,
    UsernameService,
    ProfileIdentifierPipe,
    ProfileCompletenessService,
  ],
  exports: [
    ActiveUserGuard,
    SessionInvalidationService,
    SuspensionService,
    UsernameService,
    ProfileIdentifierPipe,
    ProfileCompletenessService,
  ],
})
export class UsersModule {}
