import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  Min,
} from 'class-validator';

export class SendMessageDto {
  @IsString()
  @Length(1, 2000)
  content: string;

  @IsOptional()
  @IsUrl({ require_protocol: true })
  @Length(1, 2048)
  attachmentUrl?: string;
}

export class ListMessagesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @IsOptional()
  @IsDateString()
  before?: string;
}
