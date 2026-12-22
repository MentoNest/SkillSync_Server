import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MENTOR_ROLE } from '../users/entities/role.entity';
import { AvailabilityService } from './availability.service';
import {
  AvailabilityQueryDto,
  CreateExceptionDto,
  ReplaceSlotsDto,
  SlotInputDto,
} from './dto/availability.dto';

const validate = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

@Controller({ path: 'user/availability', version: '1' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(MENTOR_ROLE)
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get('slots')
  slots(@Req() request: AuthenticatedRequest) {
    return this.availability.listSlots(request.user!.id);
  }

  /** Replaces the weekly schedule atomically; overlaps are rejected. */
  @Put('slots')
  replaceSlots(
    @Req() request: AuthenticatedRequest,
    @Body(validate) dto: ReplaceSlotsDto,
  ) {
    return this.availability.replaceSlots(request.user!.id, dto.slots);
  }

  @Post('slots')
  @HttpCode(HttpStatus.CREATED)
  addSlot(
    @Req() request: AuthenticatedRequest,
    @Body(validate) dto: SlotInputDto,
  ) {
    return this.availability.createSlot(request.user!.id, dto);
  }

  @Put('slots/:id')
  updateSlot(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
    @Body(validate) dto: SlotInputDto,
  ) {
    return this.availability.updateSlot(request.user!.id, id, dto);
  }

  @Delete('slots/:id')
  deleteSlot(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    return this.availability.deleteSlot(request.user!.id, id);
  }

  @Get('exceptions')
  exceptions(@Req() request: AuthenticatedRequest) {
    return this.availability.listExceptions(request.user!.id);
  }

  @Post('exceptions')
  @HttpCode(HttpStatus.CREATED)
  addException(
    @Req() request: AuthenticatedRequest,
    @Body(validate) dto: CreateExceptionDto,
  ) {
    return this.availability.createException(request.user!.id, dto);
  }

  @Delete('exceptions/:id')
  deleteException(
    @Req() request: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.availability.deleteException(request.user!.id, id);
  }

  /** Availability check service exposed for integration tests and clients. */
  @Get('check')
  async check(
    @Req() request: AuthenticatedRequest,
    @Query(validate) query: AvailabilityQueryDto,
  ) {
    return {
      available: await this.availability.isAvailable(
        request.user!.id,
        query.dateTime,
      ),
    };
  }

  /** Concrete slots for the next 30 days, including timezone metadata. */
  @Get('upcoming')
  upcoming(@Req() request: AuthenticatedRequest) {
    return this.availability.next30Days(request.user!.id);
  }
}
