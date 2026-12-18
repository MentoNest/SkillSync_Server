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
import { Roles, RolesGuard } from '../../common/auth/roles.guard';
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

/** Expects an upstream JWT guard to populate `req.user`. */
@Controller({ version: '1' })
@UseGuards(RolesGuard)
export class CompletenessController {
  constructor(private readonly completeness: ProfileCompletenessService) {}

  @Get('user/profile/completeness')
  mine(@Query(pipe) query: CompletenessQuery, @CurrentUser() user: AuthUser) {
    return this.completeness.forUser(user.id, query.profileType);
  }

  @Get('admin/profiles/completeness')
  @Roles('admin')
  all(@Query(pipe) query: AdminCompletenessQuery) {
    return this.completeness.listForAdmin(query.profileType, query.page, query.limit);
  }
}
