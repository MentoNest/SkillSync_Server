import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ApiDeprecationMiddleware } from './api-deprecation.middleware';
import { AuditModule } from './audit/audit.module';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware';
import { PaginationModule } from './common/pagination/pagination.module';
import { DatabaseModule } from './database/database.module';
import { MentorsModule } from './mentors/mentors.module';

@Module({
  imports: [DatabaseModule, AuditModule, PaginationModule, MentorsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(RequestIdMiddleware, ApiDeprecationMiddleware)
      .forRoutes('*');
  }
}
