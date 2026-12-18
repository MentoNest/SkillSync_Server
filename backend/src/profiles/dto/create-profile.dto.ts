import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { SkillLevel } from '../entities/mentee-profile.entity';

export const PROFILE_TYPES = ['mentor', 'mentee'] as const;
export type ProfileType = (typeof PROFILE_TYPES)[number];

const isMentor = (dto: CreateProfileDto) => dto.profileType === 'mentor';
const isMentee = (dto: CreateProfileDto) => dto.profileType === 'mentee';

export class CreateProfileDto {
  @IsIn(PROFILE_TYPES)
  profileType: ProfileType;

  // --- mentor fields ---
  @ValidateIf(isMentor)
  @IsString()
  @Length(10, 2000)
  bio?: string;

  @ValidateIf(isMentor)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  skills?: string[];

  @ValidateIf(isMentor)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  hourlyRate?: number;

  @ValidateIf((dto: CreateProfileDto) => isMentor(dto) && dto.expertise !== undefined)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  expertise?: string[];

  // --- mentee fields ---
  @ValidateIf(isMentee)
  @IsString()
  @Length(10, 2000)
  learningGoals?: string;

  @ValidateIf(isMentee)
  @IsEnum(SkillLevel)
  skillLevel?: SkillLevel;

  @ValidateIf(isMentee)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  interests?: string[];
}
