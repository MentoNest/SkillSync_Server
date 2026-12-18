import {
  calculateCompleteness,
  isFilled,
} from './completeness.calculator';
import {
  COMPLETENESS_CACHE_TTL_SECONDS,
  completenessKey,
  ProfileCompletenessService,
} from './completeness.service';

const fullMentor = {
  bio: 'bio',
  skills: ['nest'],
  hourlyRate: '40.00',
  expertise: ['backend'],
  avatarUrl: 'https://img/x.png',
  availabilitySlots: [{ dayOfWeek: 1, start: '09:00', end: '10:00' }],
};

describe('calculateCompleteness', () => {
  it('scores a complete mentor at 100 with no missing fields', () => {
    const result = calculateCompleteness('mentor', fullMentor);
    expect(result).toMatchObject({ score: 100, bonus: 0, total: 100, suggestions: [] });
    expect(result.missingFields).toEqual([]);
  });

  it('lists missing fields with names and descriptions', () => {
    const result = calculateCompleteness('mentor', { ...fullMentor, bio: '', skills: [] });
    expect(result.score).toBe(67);
    expect(result.missingFields.map((f) => f.field)).toEqual(['bio', 'skills']);
    expect(result.missingFields[0].description).toEqual(expect.any(String));
  });

  it('only suggests improvements below 80%', () => {
    const below = calculateCompleteness('mentor', { bio: 'x' });
    expect(below.score).toBe(17);
    expect(below.suggestions).toHaveLength(5);
    const above = calculateCompleteness('mentor', { ...fullMentor, avatarUrl: null });
    expect(above.score).toBe(83);
    expect(above.suggestions).toEqual([]);
  });

  it('adds optional-field bonus up to 10 points (110 max)', () => {
    const all = calculateCompleteness('mentor', {
      ...fullMentor,
      portfolioLinks: ['https://x.dev'],
      education: 'BSc',
      certifications: ['AWS'],
    });
    expect(all).toMatchObject({ score: 100, bonus: 10, total: 110 });
    const one = calculateCompleteness('mentor', {
      ...fullMentor,
      portfolioLinks: ['https://x.dev'],
    });
    expect(one.bonus).toBe(3.33);
  });

  it('treats a zero hourly rate as missing', () => {
    expect(
      calculateCompleteness('mentor', { ...fullMentor, hourlyRate: '0.00' })
        .missingFields.map((f) => f.field),
    ).toEqual(['hourlyRate']);
  });

  it('scores mentees on goals, level and interests with no bonus', () => {
    expect(
      calculateCompleteness('mentee', {
        learningGoals: 'learn',
        skillLevel: 'beginner',
        interests: [],
      }),
    ).toMatchObject({ score: 67, bonus: 0, total: 67 });
  });

  it('isFilled handles blanks and empties', () => {
    expect(isFilled('  ')).toBe(false);
    expect(isFilled([])).toBe(false);
    expect(isFilled(null)).toBe(false);
    expect(isFilled(['a'])).toBe(true);
  });
});

describe('ProfileCompletenessService', () => {
  function setup(options: { mentor?: object | null; mentee?: object | null; cached?: string | null } = {}) {
    const mentors = {
      findOne: jest.fn().mockResolvedValue(options.mentor ?? null),
      exists: jest.fn().mockResolvedValue(!!options.mentor),
      findAndCount: jest.fn(),
    };
    const mentees = {
      findOne: jest.fn().mockResolvedValue(options.mentee ?? null),
      exists: jest.fn().mockResolvedValue(!!options.mentee),
      findAndCount: jest.fn(),
    };
    const redis = {
      get: jest.fn().mockResolvedValue(options.cached ?? null),
      set: jest.fn(),
    };
    return {
      mentors,
      mentees,
      redis,
      service: new ProfileCompletenessService(
        mentors as never,
        mentees as never,
        redis as never,
      ),
    };
  }

  it('computes, then caches for 5 minutes', async () => {
    const { service, redis } = setup({ mentor: fullMentor });
    const result = await service.forUser('u1');
    expect(result.score).toBe(100);
    expect(redis.set).toHaveBeenCalledWith(
      completenessKey('u1', 'mentor'),
      expect.any(String),
      COMPLETENESS_CACHE_TTL_SECONDS,
    );
    expect(COMPLETENESS_CACHE_TTL_SECONDS).toBe(300);
  });

  it('serves cached results without hitting the database', async () => {
    const { service, mentors } = setup({ cached: JSON.stringify({ score: 50 }) });
    await expect(service.forUser('u1', 'mentor')).resolves.toEqual({ score: 50 });
    expect(mentors.findOne).not.toHaveBeenCalled();
  });

  it('falls back to the mentee profile and 404s when there is none', async () => {
    const mentee = setup({ mentee: { learningGoals: 'x' } });
    expect((await mentee.service.forUser('u1')).profileType).toBe('mentee');
    await expect(setup().service.forUser('u1')).rejects.toMatchObject({ status: 404 });
  });

  it('lets admins page through everyone', async () => {
    const { service, mentors } = setup();
    mentors.findAndCount.mockResolvedValue([[{ userId: 'u1', ...fullMentor }], 41]);
    const result = await service.listForAdmin('mentor', 2, 20);
    expect(mentors.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    expect(result.meta).toEqual({ total: 41, page: 2, limit: 20, totalPages: 3 });
    expect(result.data[0]).toMatchObject({ userId: 'u1', score: 100 });
  });
});
