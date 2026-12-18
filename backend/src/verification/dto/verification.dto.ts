import {
  ArrayMinSize,
  ArrayUnique,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { VerificationMethod } from '../../profiles/entities/mentor-profile.entity';

export class VerifyMentorDto {
  /** At least one method is required (email, id, credential). */
  @IsEnum(VerificationMethod, { each: true })
  @ArrayMinSize(1)
  @ArrayUnique()
  methods: VerificationMethod[];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class RequestVerificationDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}
