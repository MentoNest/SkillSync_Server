import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { FeaturedMentorsController } from './featured-mentors.controller';
import { FeaturedMentorsService } from './featured-mentors.service';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([MentorProfile])],
  controllers: [FeaturedMentorsController],
  providers: [FeaturedMentorsService],
  exports: [FeaturedMentorsService],
})
export class MentorsModule {}
