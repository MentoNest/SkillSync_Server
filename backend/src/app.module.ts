import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AccountModule } from './account/account.module';
import { AdminDashboardModule } from './admin-dashboard/dashboard.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AvailabilityModule } from './availability/availability.module';
import { ApiDeprecationMiddleware } from './api-deprecation.middleware';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { ChatModule } from './chat/chat.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { PaginationModule } from './common/pagination/pagination.module';
import { MetricsMiddleware } from './metrics/metrics.middleware';
import { PortfolioLinksModule } from './portfolio-links/portfolio-links.module';
import { ThrottlerModule } from './common/throttler/throttler.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { IndexerModule } from './indexer/indexer.module';
import { MentorsModule } from './mentors/mentors.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ProfilesModule } from './profiles/profiles.module';
import { RedisModule } from './redis/redis.module';
import { SeedModule } from './seed/seed.module';
import { SessionsModule } from './sessions/sessions.module';
import { UsersModule } from './users/users.module';
import { VerificationModule } from './verification/verification.module';

@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    AuditModule,
    PaginationModule,
    AuthModule,
    SeedModule,
    ThrottlerModule,
    ProfilesModule,
    AvailabilityModule,
    PortfolioLinksModule,
    UsersModule,
    VerificationModule,
    AccountModule,
    MentorsModule,
    NotificationsModule,
    SessionsModule,
    ChatModule,
    AdminDashboardModule,
    IndexerModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestIdMiddleware, ApiDeprecationMiddleware, MetricsMiddleware)
      .forRoutes('*');
  }
}
