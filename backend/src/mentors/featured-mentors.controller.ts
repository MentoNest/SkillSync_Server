import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/auth/auth-user';
import { Roles, RolesGuard } from '../common/auth/roles.guard';
import { ApiPaginatedQuery } from '../common/pagination/api-paginated-query.decorator';
import { PaginationQueryDto } from '../common/pagination/pagination-query.dto';
import { FeatureMentorDto, ReorderFeaturedDto } from './dto/featured.dto';
import { FeaturedMentorsService } from './featured-mentors.service';

@Controller({ version: '1' })
export class FeaturedMentorsController {
  constructor(private readonly featured: FeaturedMentorsService) {}

  /** Public. */
  @Get('mentors/featured')
  @ApiPaginatedQuery()
  list(@Query() query: PaginationQueryDto) {
    return this.featured.listFeatured(query.page, query.limit);
  }

  // Admin routes need an upstream JWT guard to populate `req.user`.

  @Post('admin/mentors/:mentorId/feature')
  @UseGuards(RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  feature(
    @Param('mentorId', ParseUUIDPipe) mentorId: string,
    @Body() dto: FeatureMentorDto,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.featured.feature(mentorId, admin.id, dto.order);
  }

  @Delete('admin/mentors/:mentorId/unfeature')
  @UseGuards(RolesGuard)
  @Roles('admin')
  unfeature(
    @Param('mentorId', ParseUUIDPipe) mentorId: string,
    @CurrentUser() admin: AuthUser,
  ) {
    return this.featured.unfeature(mentorId, admin.id);
  }

  @Patch('admin/mentors/featured/order')
  @UseGuards(RolesGuard)
  @Roles('admin')
  reorder(@Body() dto: ReorderFeaturedDto, @CurrentUser() admin: AuthUser) {
    return this.featured.reorder(dto.mentorIds, admin.id);
  }
}
