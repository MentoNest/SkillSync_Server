import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MentorProfile } from './entities/mentor-profile.entity';
import { FeaturedMentorsController } from './featured-mentors.controller';
import { FeaturedMentorsService } from './featured-mentors.service';

@Module({
  imports: [TypeOrmModule.forFeature([MentorProfile])],
  controllers: [FeaturedMentorsController],
  providers: [FeaturedMentorsService],
  exports: [FeaturedMentorsService],
})
export class MentorsModule {}
