import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { AvailabilityController } from './availability.controller';
import { AvailabilityService } from './availability.service';
import { AvailabilityException } from './entities/availability-exception.entity';
import { AvailabilitySlot } from './entities/availability-slot.entity';

@Module({
  imports: [
    AuthModule,
    TypeOrmModule.forFeature([AvailabilitySlot, AvailabilityException]),
  ],
  controllers: [AvailabilityController],
  providers: [AvailabilityService],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
