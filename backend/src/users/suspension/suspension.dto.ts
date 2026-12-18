import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class SuspendUserDto {
  @IsString()
  @Length(3, 500)
  reason: string;

  /** Days; omit or send null for a permanent suspension. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays?: number | null;
}
