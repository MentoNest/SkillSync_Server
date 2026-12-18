import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const SEARCH_ROLES = ['mentor', 'mentee', 'admin'] as const;
export const SORT_FIELDS = ['name', 'createdAt', 'rating'] as const;
export const MAX_PAGE_SIZE = 100;

export class SearchUsersDto {
  @IsOptional()
  @IsIn(SEARCH_ROLES)
  role?: (typeof SEARCH_ROLES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Mentors only: skills array must contain this value. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  skill?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit: number = 20;

  @IsOptional()
  @IsIn(SORT_FIELDS)
  sortBy: (typeof SORT_FIELDS)[number] = 'createdAt';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder: 'asc' | 'desc' = 'desc';

  /** Put verified mentors first (optional prioritisation). */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  verifiedFirst?: boolean;
}
