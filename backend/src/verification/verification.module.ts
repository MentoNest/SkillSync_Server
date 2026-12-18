import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';
import { ProfilesModule } from '../profiles/profiles.module';
import { VerificationRequest } from './verification-request.entity';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';

@Module({
  imports: [
    ProfilesModule,
    TypeOrmModule.forFeature([MentorProfile, VerificationRequest]),
  ],
  controllers: [VerificationController],
  providers: [VerificationService],
})
export class VerificationModule {}
