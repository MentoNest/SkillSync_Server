import { MenteeProfile } from './entities/mentee-profile.entity';
import { MentorProfile } from './entities/mentor-profile.entity';
import { User } from '../users/entities/user.entity';
import { PortfolioLink } from '../portfolio-links/entities/portfolio-link.entity';
import {
  DEFAULT_TIMEZONE,
  formatDateForResponse,
  resolveResponseTimezone,
} from '../common/timezone/timezone.util';

export interface PublicProfile {
  userId: string;
  profileType: 'mentor' | 'mentee';
  profileTypes: Array<'mentor' | 'mentee'>;
  isVerified: boolean;
  displayName: string | null;
  timezone: string;
  joinedAt: string;
  joinedAtUtc: string;
  joinedAtLocal: string;
  displayTimezone: string;
  mentor?: {
    avatarUrl: string | null;
    bio: string;
    skills: string[];
    hourlyRate: number;
    expertise: string[];
    averageRating: number;
    totalSessions: number;
  };
  mentee?: {
    goals: string;
    interests: string[];
  };
  /** Only populated when the profile owner has portfolio links. */
  portfolioLinks?: Array<{
    id: string;
    platform: string;
    url: string;
    title: string | null;
  }>;
}

/**
 * Builds the public view. Only whitelisted fields are copied: wallet address,
 * email, status, verification notes and other internal fields never leave here.
 */
export function toPublicProfile(
  user: User,
  mentor?: MentorProfile | null,
  mentee?: MenteeProfile | null,
  links: PortfolioLink[] = [],
  acceptTimezone?: string,
): PublicProfile | null {
  if (!mentor && !mentee) return null;

  const profileTypes: PublicProfile['profileTypes'] = [];
  if (mentor) profileTypes.push('mentor');
  if (mentee) profileTypes.push('mentee');
  const displayTimezone = resolveResponseTimezone(acceptTimezone, user.timezone);
  const joinedAt = formatDateForResponse(user.createdAt, displayTimezone);

  return {
    userId: user.id,
    profileType: mentor ? 'mentor' : 'mentee',
    profileTypes,
    isVerified: mentor?.isVerified ?? false,
    displayName: user.displayName,
    timezone: user.timezone ?? DEFAULT_TIMEZONE,
    joinedAt: joinedAt.utc,
    joinedAtUtc: joinedAt.utc,
    joinedAtLocal: joinedAt.local,
    displayTimezone: joinedAt.timezone,
    ...(mentor && {
      mentor: {
        avatarUrl: mentor.avatarUrl,
        bio: mentor.bio,
        skills: mentor.skills ?? [],
        hourlyRate: Number(mentor.hourlyRate),
        expertise: mentor.expertise ?? [],
        averageRating: Number(mentor.averageRating),
        totalSessions: mentor.totalSessions,
      },
    }),
    ...(mentee && {
      mentee: {
        goals: mentee.learningGoals,
        interests: mentee.interests ?? [],
      },
    }),
    ...(links.length > 0 && {
      portfolioLinks: links.map((link) => ({
        id: link.id,
        platform: link.platform,
        url: link.url,
        title: link.title,
      })),
    }),
  };
}
