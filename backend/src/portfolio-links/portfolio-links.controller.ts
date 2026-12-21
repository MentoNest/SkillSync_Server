import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ADMIN_ROLE } from '../users/entities/role.entity';
import { CreatePortfolioLinkDto } from './dto/create-portfolio-link.dto';
import { PortfolioLinksService } from './portfolio-links.service';

const validate = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@Controller({ path: 'user/portfolio-links', version: '1' })
@UseGuards(JwtAuthGuard)
export class PortfolioLinksController {
  constructor(private readonly links: PortfolioLinksService) {}

  @Get()
  list(@Req() request: AuthenticatedRequest) {
    return this.links.list(request.user!.id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  add(
    @Req() request: AuthenticatedRequest,
    @Body(validate) dto: CreatePortfolioLinkDto,
  ) {
    return this.links.add(request.user!.id, dto);
  }

  @Delete(':id')
  remove(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.links.remove(request.user!.id, id);
  }
}

@Controller({ path: 'admin/portfolio-links', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(ADMIN_ROLE)
export class AdminPortfolioLinksController {
  constructor(private readonly links: PortfolioLinksService) {}

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.links.removeByAdmin(id);
  }
}
