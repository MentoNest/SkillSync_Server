import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MentorProfile } from '../profile/mentor-profile.entity';
import { MentorProfileController } from './mentor-profile.controller';
import { MentorProfileService } from './mentor-profile.service';
import { PortfolioLink } from './portfolio-link.entity';
import { PortfolioLinksController } from './portfolio-links.controller';
import { PortfolioLinksService } from './portfolio-links.service';
import { RoleEntity } from './role.entity';
import { User } from './user.entity';
import { UserController } from './user.controller';
import { UserService } from './user.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, RoleEntity, PortfolioLink, MentorProfile]), AuthModule],
  controllers: [UserController, PortfolioLinksController, MentorProfileController],
  providers: [UserService, PortfolioLinksService, MentorProfileService],
  exports: [UserService, PortfolioLinksService, MentorProfileService],
})
export class UserModule {}
