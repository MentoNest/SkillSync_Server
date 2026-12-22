import { MentorProfile } from './entities/mentor-profile.entity';
import { toPublicProfile } from './public-profile.mapper';
import {
  PUBLIC_PROFILE_TTL_SECONDS,
  PublicProfilesService,
  publicProfileKey,
} from './public-profiles.service';
import { User } from '../users/entities/user.entity';
import { MenteeProfile } from './entities/mentee-profile.entity';

const user = {
  id: 'u1',
  walletAddress: 'GSECRETWALLET',
  email: 'secret@example.com',
  status: 'active',
  displayName: 'Ada',
  createdAt: new Date('2025-01-02T00:00:00.000Z'),
} as unknown as User;

const mentor = {
  avatarUrl: 'https://img/x.png',
  bio: 'bio',
  skills: ['nest'],
  expertise: ['backend'],
  hourlyRate: '40.00',
  averageRating: '4.50',
  totalSessions: 12,
  isVerified: true,
  verificationNotes: 'internal only',
  verifiedBy: 'admin-1',
} as unknown as MentorProfile;

const mentee = {
  learningGoals: 'learn rust',
  interests: ['rust'],
} as unknown as MenteeProfile;

describe('toPublicProfile', () => {
  it('exposes mentor fields and never sensitive ones', () => {
    const profile = toPublicProfile(user, mentor, null)!;
    expect(profile).toMatchObject({
      userId: 'u1',
      profileType: 'mentor',
      isVerified: true,
      displayName: 'Ada',
      mentor: { hourlyRate: 40, averageRating: 4.5, totalSessions: 12 },
    });
    const json = JSON.stringify(profile);
    for (const leaked of ['GSECRETWALLET', 'secret@example.com', 'internal only', 'admin-1']) {
      expect(json).not.toContain(leaked);
    }
  });

  it('exposes only goals and interests for mentees', () => {
    const profile = toPublicProfile(user, null, mentee)!;
    expect(profile.profileType).toBe('mentee');
    expect(profile.isVerified).toBe(false);
    expect(profile.mentee).toEqual({ goals: 'learn rust', interests: ['rust'] });
    expect(profile.mentor).toBeUndefined();
  });

  it('reports both profile types for dual users', () => {
    expect(toPublicProfile(user, mentor, mentee)!.profileTypes).toEqual([
      'mentor',
      'mentee',
    ]);
  });

  it('returns null when the user has no profile', () => {
    expect(toPublicProfile(user, null, null)).toBeNull();
  });
});

describe('PublicProfilesService', () => {
  function setup(found: unknown, cached: string | null = null) {
    const users = { findOne: jest.fn().mockResolvedValue(found) };
    const redis = {
      get: jest.fn().mockResolvedValue(cached),
      set: jest.fn(),
      del: jest.fn(),
    };
    return {
      users,
      redis,
      service: new PublicProfilesService(users as never, redis as never),
    };
  }

  it('returns 404 for an unknown user', async () => {
    const { service, redis } = setup(null);
    await expect(service.get('u1')).rejects.toMatchObject({ status: 404 });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('returns 404 for a user without any profile', async () => {
    const { service } = setup({ ...user, mentorProfile: null, menteeProfile: null });
    await expect(service.get('u1')).rejects.toMatchObject({ status: 404 });
  });

  it('caches the response for 5 minutes', async () => {
    const { service, redis } = setup({ ...user, mentorProfile: mentor });
    await service.get('u1');
    expect(redis.set).toHaveBeenCalledWith(
      publicProfileKey('u1'),
      expect.any(String),
      PUBLIC_PROFILE_TTL_SECONDS,
    );
    expect(PUBLIC_PROFILE_TTL_SECONDS).toBe(300);
  });

  it('serves from cache without touching the database', async () => {
    const cached = JSON.stringify({
      user: { id: 'u1', displayName: 'Ada', timezone: 'UTC', createdAt: '2025-01-02T00:00:00.000Z' },
      mentor,
      mentee: null,
      links: [],
    });
    const { service, users } = setup(null, cached);
    await expect(service.get('u1')).resolves.toMatchObject({
      userId: 'u1',
      joinedAtUtc: '2025-01-02T00:00:00.000Z',
      displayTimezone: 'UTC',
    });
    expect(users.findOne).not.toHaveBeenCalled();
  });

  it('applies Accept-Timezone over user timezone when rendering cached profile', async () => {
    const cached = JSON.stringify({
      user: { id: 'u1', displayName: 'Ada', timezone: 'America/New_York', createdAt: '2025-01-02T00:00:00.000Z' },
      mentor,
      mentee: null,
      links: [],
    });
    const { service } = setup(null, cached);
    const profile = await service.get('u1', 'Europe/Paris');
    expect(profile.joinedAtUtc).toBe('2025-01-02T00:00:00.000Z');
    expect(profile.joinedAtLocal).toBe('2025-01-02T01:00:00.000+01:00');
    expect(profile.displayTimezone).toBe('Europe/Paris');
  });
});
