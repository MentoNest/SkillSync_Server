import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  DuplicateResourceException,
  ResourceNotFoundException,
} from '../common/errors/app-exceptions';
import { MentorProfile } from '../profile/mentor-profile.entity';
import { CreateMentorProfileDto, UpdateMentorProfileDto } from './dto/mentor-profile.dto';

@Injectable()
export class MentorProfileService {
  constructor(
    @InjectRepository(MentorProfile)
    private readonly profiles: Repository<MentorProfile>,
  ) {}

  async create(walletAddress: string, dto: CreateMentorProfileDto): Promise<MentorProfile> {
    if (await this.profiles.existsBy({ walletAddress })) {
      throw new DuplicateResourceException('A mentor profile already exists for this account.');
    }

    const profile = this.profiles.create({
      ...dto,
      walletAddress,
      expertiseAreas: dto.expertiseAreas ?? [],
      yearsOfExperience: dto.yearsOfExperience ?? 0,
      currentRole: dto.currentRole ?? null,
      company: dto.company ?? null,
      education: dto.education ?? [],
      certifications: dto.certifications ?? [],
      mentoringStyle: dto.mentoringStyle ?? null,
      hourlyRateUsdCents: dto.hourlyRateUsdCents ?? null,
      maxMentees: dto.maxMentees ?? 3,
      languages: dto.languages ?? ['English'],
      isActive: dto.isActive ?? true,
      isVerified: false,
      totalMentoringHours: 0,
      averageRating: 0,
      reviewCount: 0,
    });
    return this.profiles.save(profile);
  }

  async findMine(walletAddress: string): Promise<MentorProfile> {
    return this.findOrThrow(walletAddress);
  }

  async updateMine(
    walletAddress: string,
    dto: UpdateMentorProfileDto,
  ): Promise<MentorProfile> {
    const profile = await this.findOrThrow(walletAddress);
    this.profiles.merge(profile, dto);
    return this.profiles.save(profile);
  }

  async removeMine(walletAddress: string): Promise<void> {
    const profile = await this.findOrThrow(walletAddress);
    await this.profiles.remove(profile);
  }

  private async findOrThrow(walletAddress: string): Promise<MentorProfile> {
    const profile = await this.profiles.findOneBy({ walletAddress });
    if (!profile) throw new ResourceNotFoundException('Mentor profile', walletAddress);
    return profile;
  }
}