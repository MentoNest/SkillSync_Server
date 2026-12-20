import { SkillLevel } from '../profiles/entities/mentee-profile.entity';
import { AvailabilitySlot, VerificationMethod } from '../profiles/entities/mentor-profile.entity';
import { ADMIN_ROLE, MENTEE_ROLE, MENTOR_ROLE } from '../users/entities/role.entity';
import { TEST_ADMIN_WALLET } from './seed.config';

export interface DemoMentorProfile {
  bio: string;
  skills: string[];
  expertise: string[];
  hourlyRate: string;
  averageRating: string;
  totalSessions: number;
  isVerified: boolean;
  verifiedAt: Date;
  verificationMethods: VerificationMethod[];
  availabilitySlots: AvailabilitySlot[];
  portfolioLinks: string[];
  education: string;
  certifications: string[];
}

export interface DemoMenteeProfile {
  learningGoals: string;
  skillLevel: SkillLevel;
  interests: string[];
}

export interface DemoAccountDefinition {
  key: 'admin' | 'mentor' | 'mentee';
  walletAddress: string;
  email: string;
  username: string;
  displayName: string;
  roles: string[];
  mentorProfile?: DemoMentorProfile;
  menteeProfile?: DemoMenteeProfile;
}

/**
 * Deterministic, non-production accounts used for local development, demos and
 * tests. Wallets are public addresses only; no secret keys are stored here.
 */
export const DEMO_ACCOUNTS: readonly DemoAccountDefinition[] = [
  {
    key: 'admin',
    walletAddress: TEST_ADMIN_WALLET,
    email: 'demo-admin@example.com',
    username: 'demo_admin',
    displayName: 'Demo Admin',
    roles: [ADMIN_ROLE],
  },
  {
    key: 'mentor',
    walletAddress: 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ',
    email: 'demo-mentor@example.com',
    username: 'demo_mentor',
    displayName: 'Demo Mentor',
    roles: [MENTOR_ROLE],
    mentorProfile: {
      bio: 'Demo mentor helping developers ship production-ready Stellar applications and Rust smart contracts.',
      skills: ['Stellar', 'Soroban', 'Rust', 'TypeScript', 'React'],
      expertise: ['Smart Contracts', 'Full-stack Development', 'Web3'],
      hourlyRate: '50.00',
      averageRating: '4.90',
      totalSessions: 42,
      isVerified: true,
      verifiedAt: new Date('2026-01-01T00:00:00.000Z'),
      verificationMethods: [VerificationMethod.Credential],
      availabilitySlots: [
        { dayOfWeek: 1, start: '09:00', end: '12:00' },
        { dayOfWeek: 3, start: '14:00', end: '17:00' },
      ],
      portfolioLinks: ['https://github.com/stellar'],
      education: 'Demo Mentor Academy',
      certifications: ['Stellar Smart Contracts'],
    },
  },
  {
    key: 'mentee',
    walletAddress: 'GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H',
    email: 'demo-mentee@example.com',
    username: 'demo_mentee',
    displayName: 'Demo Mentee',
    roles: [MENTEE_ROLE],
    menteeProfile: {
      learningGoals: 'Build production-ready Stellar smart contracts and contribute to open-source Web3 projects.',
      skillLevel: SkillLevel.Intermediate,
      interests: ['Stellar', 'Rust', 'Web3'],
    },
  },
];
