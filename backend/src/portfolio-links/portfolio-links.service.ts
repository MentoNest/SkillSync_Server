import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CreatePortfolioLinkDto } from './dto/create-portfolio-link.dto';
import { PortfolioLink } from './entities/portfolio-link.entity';
import {
  detectPlatform,
  isDuplicateUrl,
  normalizeUrl,
  ownershipVerificationEnabled,
  sanitizeTitle,
  verifyOwnershipPattern,
} from './portfolio-links.utils';

export const MAX_PORTFOLIO_LINKS = 10;

@Injectable()
export class PortfolioLinksService {
  constructor(
    @InjectRepository(PortfolioLink)
    private readonly links: Repository<PortfolioLink>,
  ) {}

  list(userId: string): Promise<PortfolioLink[]> {
    return this.links.find({ where: { userId }, order: { createdAt: 'ASC' } });
  }

  async add(
    userId: string,
    dto: CreatePortfolioLinkDto,
  ): Promise<PortfolioLink> {
    let url: string;
    try {
      url = normalizeUrl(dto.url);
    } catch {
      throw new BadRequestException('portfolio.url.invalid');
    }
    const existing = await this.list(userId);
    if (existing.length >= MAX_PORTFOLIO_LINKS) {
      throw new BadRequestException('portfolio.limit');
    }
    if (isDuplicateUrl(url, existing)) {
      throw new ConflictException('portfolio.duplicate');
    }
    const platform = dto.platform ?? detectPlatform(url);
    if (
      ownershipVerificationEnabled() &&
      !verifyOwnershipPattern(url, platform)
    ) {
      throw new BadRequestException('portfolio.ownership');
    }
    return this.links.save(
      this.links.create({
        userId,
        platform,
        url,
        title: sanitizeTitle(dto.title),
      }),
    );
  }

  async remove(userId: string, id: string): Promise<void> {
    const result = await this.links.delete({ id, userId });
    if (!result.affected)
      throw new NotFoundException('Portfolio link not found');
  }

  async removeByAdmin(id: string): Promise<void> {
    const result = await this.links.delete({ id });
    if (!result.affected)
      throw new NotFoundException('Portfolio link not found');
  }
}
