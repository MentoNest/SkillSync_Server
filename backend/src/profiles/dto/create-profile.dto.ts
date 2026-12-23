import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  MENTORING_STYLES,
  SkillLevel,
} from '../entities/mentee-profile.entity';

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
  @Length(10, 1000)
  bio?: string;

  @ValidateIf(isMentor)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  skills?: string[];

  @ValidateIf(isMentor)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  hourlyRate?: number;

  @ValidateIf(
    (dto: CreateProfileDto) => isMentor(dto) && dto.expertise !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  expertise?: string[];

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentor(dto) && dto.yearsOfExperience !== undefined,
  )
  @IsInt()
  @Min(0)
  @Max(70)
  yearsOfExperience?: number;

  @ValidateIf(
    (dto: CreateProfileDto) => isMentor(dto) && dto.currentRole !== undefined,
  )
  @IsString()
  @MaxLength(200)
  currentRole?: string;

  @ValidateIf(
    (dto: CreateProfileDto) => isMentor(dto) && dto.company !== undefined,
  )
  @IsString()
  @MaxLength(200)
  company?: string;

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentor(dto) && dto.languagesSpoken !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  languagesSpoken?: string[];

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentor(dto) && dto.mentoringStyleDescription !== undefined,
  )
  @IsString()
  @Length(0, 1000)
  mentoringStyleDescription?: string;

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

  // --- additional mentee profile fields ---
  @ValidateIf(
    (dto: CreateProfileDto) => isMentee(dto) && dto.goals !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  goals?: string[];

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentee(dto) && dto.preferredMentoringStyles !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(MENTORING_STYLES, { each: true })
  preferredMentoringStyles?: string[];

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentee(dto) && dto.timeCommitmentHoursPerWeek !== undefined,
  )
  @IsInt()
  @Min(0)
  @Max(168)
  timeCommitmentHoursPerWeek?: number;

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentee(dto) && dto.professionalBackground !== undefined,
  )
  @IsString()
  @Length(0, 2000)
  professionalBackground?: string;

  @ValidateIf(
    (dto: CreateProfileDto) => isMentee(dto) && dto.jobTitle !== undefined,
  )
  @IsString()
  @MaxLength(200)
  jobTitle?: string;

  @ValidateIf(
    (dto: CreateProfileDto) => isMentee(dto) && dto.industry !== undefined,
  )
  @IsString()
  @MaxLength(200)
  industry?: string;

  @ValidateIf(
    (dto: CreateProfileDto) =>
      isMentee(dto) && dto.portfolioLinks !== undefined,
  )
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({ protocols: ['https'] }, { each: true })
  portfolioLinks?: string[];
}
