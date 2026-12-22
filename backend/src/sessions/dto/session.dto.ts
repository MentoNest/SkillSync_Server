import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination/pagination-query.dto';
import { SessionStatus } from '../entities/session.entity';

export class CreateSessionDto {
  @IsUUID()
  mentorId: string;

  @IsOptional()
  @IsString()
  @Length(3, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsDateString()
  startTime?: string;

  /** Alias accepted for API clients that use the entity field name. */
  @IsOptional()
  @IsDateString()
  scheduledStart?: string;

  /** Alias accepted for API clients that call the start instant scheduledAt. */
  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsDateString()
  endTime?: string;

  /** Alias accepted for API clients that use the entity field name. */
  @IsOptional()
  @IsDateString()
  scheduledEnd?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  /** Alias for durationMinutes. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  duration?: number;

  @IsOptional()
  @IsString()
  @Length(2, 64)
  timezone?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2048)
  meetingUrl?: string;

  /** Alias for meetingUrl. */
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  meetingLink?: string;
}

export class UpdateSessionDto {
  @IsOptional()
  @IsString()
  @Length(3, 200)
  title?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  description?: string;

  @IsOptional()
  @IsDateString()
  startTime?: string;

  @IsOptional()
  @IsDateString()
  scheduledStart?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsDateString()
  endTime?: string;

  @IsOptional()
  @IsDateString()
  scheduledEnd?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(480)
  duration?: number;

  @IsOptional()
  @IsString()
  @Length(2, 64)
  timezone?: string;

  @IsOptional()
  @IsString()
  @Length(0, 2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2048)
  meetingUrl?: string;

  @IsOptional()
  @IsString()
  @Length(1, 2048)
  meetingLink?: string;
}

export class CancelSessionDto {
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class ListSessionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  upcoming?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  all?: string;
}
