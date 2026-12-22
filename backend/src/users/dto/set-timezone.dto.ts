import { IsString, MaxLength } from 'class-validator';
import { IsIanaTimezone } from '../../common/timezone/timezone.validator';

export class SetTimezoneDto {
  @IsString()
  @MaxLength(64)
  @IsIanaTimezone()
  timezone!: string;
}
