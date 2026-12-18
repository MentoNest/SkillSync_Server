import {
  Controller,
  Get,
  Query,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/auth/auth-user';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { ActiveUserGuard } from '../../users/status/active-user.guard';
import { ProfileCompletenessService } from './completeness.service';
import { ProfileType } from './completeness.calculator';

export class CompletenessQuery {
  @IsOptional()
  @IsIn(['mentor', 'mentee'])
  profileType?: ProfileType;
}

export class AdminCompletenessQuery {
  @IsOptional()
  @IsIn(['mentor', 'mentee'])
  profileType: ProfileType = 'mentor';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

/** Authenticated with the JWT guard; admin routes also require the `admin` role. */
@Controller({ version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
export class CompletenessController {
  constructor(private readonly completeness: ProfileCompletenessService) {}

  @Get('user/profile/completeness')
  @UseGuards(ActiveUserGuard)
  mine(@Query(pipe) query: CompletenessQuery, @CurrentUser() user: AuthUser) {
    return this.completeness.forUser(user.id, query.profileType);
  }

  @Get('admin/profiles/completeness')
  @Roles('admin')
  all(@Query(pipe) query: AdminCompletenessQuery) {
    return this.completeness.listForAdmin(query.profileType, query.page, query.limit);
  }
}
