import { Module } from '@nestjs/common';
import { SlidingWindowService } from './sliding-window.service';
import { ThrottlerGuard } from './throttler.guard';

@Module({
  providers: [SlidingWindowService, ThrottlerGuard],
  exports: [SlidingWindowService, ThrottlerGuard],
})
export class ThrottlerModule {}
