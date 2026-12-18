import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsInt, IsOptional, IsUUID, Min } from 'class-validator';

export class FeatureMentorDto {
  /** Position on the featured list; defaults to the end. */
  @IsOptional()
  @IsInt()
  @Min(1)
  order?: number;
}

export class ReorderFeaturedDto {
  /** Every currently featured mentor id, in the desired order. */
  @IsUUID('all', { each: true })
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  mentorIds: string[];
}
