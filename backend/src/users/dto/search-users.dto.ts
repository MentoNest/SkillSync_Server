import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { UserQueryDto } from './user-query.dto';

export const SEARCH_ROLES = ['mentor', 'mentee', 'admin'] as const;
export const SORT_FIELDS = ['name', 'createdAt', 'rating'] as const;

/** Discovery-search parameters; extends the shared pagination/query fields. */
export class SearchUsersDto extends UserQueryDto {
  @IsOptional()
  @IsIn(SEARCH_ROLES)
  role?: (typeof SEARCH_ROLES)[number];

  /** Mentors only: skills array must contain this value. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  skill?: string;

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
