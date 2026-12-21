import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { IsIanaTimezone } from '../timezone.validator';

export class SetTimezoneDto {
  @ApiProperty({
    description: 'IANA timezone identifier used for displaying date/time values.',
    example: 'America/New_York',
  })
  @IsString()
  @MaxLength(64)
  @IsIanaTimezone()
  timezone!: string;
}
