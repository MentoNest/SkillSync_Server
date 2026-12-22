import { ResourceNotFoundException } from '../../common/errors/app-exceptions';
import { MentorProfile } from '../../profile/mentor-profile.entity';
import { CreateMentorProfileDto } from '../dto/mentor-profile.dto';
import { MentorProfileService } from '../mentor-profile.service';

const WALLET = 'GDQP2KPQGKIHYJGXNUIYOMHARUARCA7DJT5FO2FFOOKY3B2WSQHG4W37';
const CREATE_DTO: CreateMentorProfileDto = {
  bio: 'Senior engineer focused on distributed systems.',
  skills: ['TypeScript', 'NestJS'],
};

function makeProfile(overrides: Partial<MentorProfile> = {}): MentorProfile {
  return Object.assign(new MentorProfile(), {
    id: 'mentor-profile-id',
    walletAddress: WALLET,
    bio: CREATE_DTO.bio,
    skills: CREATE_DTO.skills,
    expertiseAreas: [],
    yearsOfExperience: 0,
    currentRole: null,
    company: null,
    education: [],
    certifications: [],
    mentoringStyle: null,
    hourlyRateUsdCents: null,
    maxMentees: 3,
    languages: ['English'],
    isActive: true,
    isVerified: false,
    totalMentoringHours: 0,
    averageRating: 0,
    reviewCount: 0,
    profileCompletionPercentage: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });
}

function makeService(existing: MentorProfile | null = null) {
  const saved = makeProfile();
  const repository = {
    existsBy: jest.fn().mockResolvedValue(Boolean(existing)),
    create: jest.fn((data: Partial<MentorProfile>) => Object.assign(new MentorProfile(), data)),
    save: jest.fn().mockImplementation(async (profile: MentorProfile) => {
      profile.updateCompletionPercentage();
      return profile;
    }),
    findOneBy: jest.fn().mockResolvedValue(existing ?? saved),
    merge: jest.fn((profile: MentorProfile, dto: Partial<MentorProfile>) => Object.assign(profile, dto)),
    remove: jest.fn().mockResolvedValue(undefined),
  };
  return { service: new MentorProfileService(repository as never), repository, saved };
}

describe('MentorProfileService', () => {
  it('creates profiles with safe defaults and computed completion', async () => {
    const { service, repository } = makeService();

    const profile = await service.create(WALLET, CREATE_DTO);

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        walletAddress: WALLET,
        expertiseAreas: [],
        languages: ['English'],
        isVerified: false,
        totalMentoringHours: 0,
        averageRating: 0,
        reviewCount: 0,
      }),
    );
    expect(profile.profileCompletionPercentage).toBe(30);
  });

  it('does not allow a second profile for the same wallet', async () => {
    const { service } = makeService(makeProfile());

    await expect(service.create(WALLET, CREATE_DTO)).rejects.toThrow(
      'A mentor profile already exists for this account.',
    );
  });

  it('updates profile fields for the authenticated wallet', async () => {
    const { service, repository, saved } = makeService();

    const updated = await service.updateMine(WALLET, { company: 'SkillSync' });

    expect(repository.findOneBy).toHaveBeenCalledWith({ walletAddress: WALLET });
    expect(updated.company).toBe('SkillSync');
    expect(saved.company).toBe('SkillSync');
  });

  it('reports a missing profile', async () => {
    const { service, repository } = makeService();
    repository.findOneBy.mockResolvedValue(null);

    await expect(service.findMine(WALLET)).rejects.toBeInstanceOf(ResourceNotFoundException);
  });
});