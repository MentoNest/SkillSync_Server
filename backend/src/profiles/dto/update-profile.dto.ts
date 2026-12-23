import { plainToInstance, Transform } from 'class-transformer';
import { validate } from 'class-validator';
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
} from 'class-validator';
import { AppBadRequestException } from '../../common/exceptions/app.exceptions';
import { validationExceptionFactory } from '../../common/filters/validation-errors';
import {
  MENTORING_STYLES,
  SkillLevel,
} from '../entities/mentee-profile.entity';
import { PROFILE_TYPES, ProfileType } from './create-profile.dto';

/** Trims surrounding whitespace so stored values are normalized. */
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Trims every string entry of an array field. */
const trimEach = ({ value }: { value: unknown }): unknown =>
  Array.isArray(value)
    ? (value as unknown[]).map((item) =>
        typeof item === 'string' ? item.trim() : item,
      )
    : value;

/** Partial mentor update: every field is optional and individually validated. */
export class UpdateMentorProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(10, 1000)
  bio?: string;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  skills?: string[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1000)
  hourlyRate?: number;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  expertise?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(70)
  yearsOfExperience?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  currentRole?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  company?: string;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  languagesSpoken?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 1000)
  mentoringStyleDescription?: string;
}

/** Partial mentee update: every field is optional and individually validated. */
export class UpdateMenteeProfileDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(10, 2000)
  learningGoals?: string;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  goals?: string[];

  @IsOptional()
  @IsEnum(SkillLevel)
  skillLevel?: SkillLevel;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @IsString({ each: true })
  interests?: string[];

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(10)
  @IsIn(MENTORING_STYLES, { each: true })
  preferredMentoringStyles?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(168)
  timeCommitmentHoursPerWeek?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(0, 2000)
  professionalBackground?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  jobTitle?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  industry?: string;

  @IsOptional()
  @Transform(trimEach)
  @IsArray()
  @ArrayMaxSize(10)
  @IsUrl({ protocols: ['https'] }, { each: true })
  portfolioLinks?: string[];
}

export type ProfilePatchDto = UpdateMentorProfileDto | UpdateMenteeProfileDto;

export interface ParsedProfilePatch {
  profileType: ProfileType;
  dto: ProfilePatchDto;
}

/**
 * Validates a `PATCH /user/profile/:type` body against the DTO that matches the
 * path `type`. Unknown fields are rejected and validation failures use the shared
 * `{ field, errors[] }` response shape.
 */
export async function parseProfilePatch(
  type: string,
  body: unknown,
): Promise<ParsedProfilePatch> {
  if (!PROFILE_TYPES.includes(type as ProfileType)) {
    throw new AppBadRequestException(
      `Unsupported profile type '${type}'. Expected one of: ${PROFILE_TYPES.join(', ')}.`,
    );
  }

  const profileType = type as ProfileType;
  const payload = (body ?? {}) as Record<string, unknown>;
  const instance =
    profileType === 'mentor'
      ? plainToInstance(UpdateMentorProfileDto, payload)
      : plainToInstance(UpdateMenteeProfileDto, payload);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  if (errors.length > 0) throw validationExceptionFactory(errors);

  return { profileType, dto: instance };
}
