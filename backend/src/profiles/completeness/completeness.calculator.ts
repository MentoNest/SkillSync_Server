export type ProfileType = 'mentor' | 'mentee';

export interface FieldRule {
  field: string;
  description: string;
}

export const MENTOR_REQUIRED: FieldRule[] = [
  { field: 'bio', description: 'Write a short bio about yourself' },
  { field: 'skills', description: 'List the skills you can teach' },
  { field: 'hourlyRate', description: 'Set your hourly rate' },
  { field: 'expertise', description: 'Add your areas of expertise' },
  { field: 'avatarUrl', description: 'Upload a profile picture' },
  { field: 'availabilitySlots', description: 'Add your availability slots' },
  { field: 'yearsOfExperience', description: 'Enter your years of experience' },
  { field: 'currentRole', description: 'Add your current role or job title' },
  { field: 'languagesSpoken', description: 'List the languages you speak' },
  {
    field: 'mentoringStyleDescription',
    description: 'Describe your mentoring style',
  },
];

export const MENTEE_REQUIRED: FieldRule[] = [
  { field: 'learningGoals', description: 'Describe your learning goals' },
  { field: 'skillLevel', description: 'Select your current skill level' },
  { field: 'interests', description: 'Add your areas of interest' },
];

/** Mentor-only extras; together they are worth up to BONUS_MAX points. */
export const MENTOR_OPTIONAL: FieldRule[] = [
  { field: 'portfolioLinks', description: 'Link to your portfolio' },
  { field: 'educationHistory', description: 'Add your education history' },
  { field: 'certificationsHistory', description: 'Add your certifications' },
  { field: 'company', description: 'Add your current company or employer' },
];

export const BONUS_MAX = 10;
export const SUGGESTION_THRESHOLD = 80;

export interface CompletenessResult {
  profileType: ProfileType;
  /** Share of required fields filled, 0-100. */
  score: number;
  /** Optional-field bonus, 0-10. */
  bonus: number;
  /** score + bonus, capped at 110. */
  total: number;
  missingFields: FieldRule[];
  /** Only present below the 80% threshold. */
  suggestions: string[];
}

export function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return value > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** `hourlyRate` arrives as a numeric string from Postgres; 0 counts as unset. */
function filled(value: unknown): boolean {
  return typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)
    ? Number(value) > 0
    : isFilled(value);
}

export function calculateCompleteness(
  profileType: ProfileType,
  profile: Record<string, unknown>,
): CompletenessResult {
  const required = profileType === 'mentor' ? MENTOR_REQUIRED : MENTEE_REQUIRED;
  const optional = profileType === 'mentor' ? MENTOR_OPTIONAL : [];

  const missingFields = required.filter((rule) => !filled(profile[rule.field]));
  const score = Math.round(
    ((required.length - missingFields.length) / required.length) * 100,
  );

  const optionalFilled = optional.filter((rule) => filled(profile[rule.field])).length;
  const bonus = optional.length
    ? Math.round((optionalFilled / optional.length) * BONUS_MAX * 100) / 100
    : 0;

  return {
    profileType,
    score,
    bonus,
    total: Math.min(110, score + bonus),
    missingFields,
    suggestions:
      score < SUGGESTION_THRESHOLD ? missingFields.map((rule) => rule.description) : [],
  };
}
