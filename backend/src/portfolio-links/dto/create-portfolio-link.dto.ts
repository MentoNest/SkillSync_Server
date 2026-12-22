import { IsIn, IsOptional, IsString, IsUrl, MaxLength } from 'class-validator';
import { PLATFORMS } from '../entities/portfolio-link.entity';
import type { PortfolioPlatform } from '../entities/portfolio-link.entity';

export class CreatePortfolioLinkDto {
  /** HTTPS is required: plain HTTP and scheme-relative URLs are rejected. */
  @IsUrl({
    protocols: ['https'],
    require_tld: true,
    require_valid_protocol: true,
  })
  @MaxLength(2048)
  url: string;

  /** Optional: inferred from the hostname when omitted. */
  @IsOptional()
  @IsIn(PLATFORMS)
  platform?: PortfolioPlatform;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  title?: string;
}
