import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { DashboardService } from './dashboard.service';

@Controller({ path: 'admin/dashboard', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get()
  overview() {
    return this.dashboard.getStats();
  }

  @Get('stats')
  stats() {
    return this.dashboard.getStats();
  }

  @Get('overview')
  statsAlias() {
    return this.dashboard.getStats();
  }

  @Get('session-stats')
  sessionStats() {
    return this.dashboard.getSessionStats();
  }

  @Get('recent')
  recent(@Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number) {
    return this.dashboard.getRecent(limit);
  }

  @Get('recent-activity')
  recentActivity(
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ) {
    return this.dashboard.getRecent(limit);
  }

  @Get('user-growth')
  userGrowth(@Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number) {
    return this.dashboard.getUserGrowth(days);
  }
}
