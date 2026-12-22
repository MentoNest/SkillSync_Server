import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import {
  AdminPortfolioLinksController,
  PortfolioLinksController,
} from './portfolio-links.controller';
import { PortfolioLinksService } from './portfolio-links.service';
import { PortfolioLink } from './entities/portfolio-link.entity';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([PortfolioLink])],
  controllers: [PortfolioLinksController, AdminPortfolioLinksController],
  providers: [PortfolioLinksService],
  exports: [PortfolioLinksService],
})
export class PortfolioLinksModule {}
