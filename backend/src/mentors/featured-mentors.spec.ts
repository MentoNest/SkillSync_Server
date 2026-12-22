import { featuredConfig, featuredCutoff } from './featured-config';
import {
  FeaturedMentorsService,
  prioritizeFeatured,
  toFeaturedCard,
} from './featured-mentors.service';
import { MentorProfile } from '../profiles/entities/mentor-profile.entity';

const DAY = 24 * 60 * 60 * 1000;

describe('featured config', () => {
  it('defaults to 10 mentors and 30 days', () => {
    expect(featuredConfig({})).toEqual({ max: 10, durationDays: 30 });
    expect(featuredConfig({ FEATURED_MAX: '3', FEATURED_DURATION_DAYS: '7' })).toEqual({
      max: 3,
      durationDays: 7,
    });
    expect(featuredConfig({ FEATURED_MAX: '-1' }).max).toBe(10);
  });

  it('computes the expiry cutoff', () => {
    const now = new Date('2026-06-30T00:00:00.000Z');
    expect(featuredCutoff(now, {}).toISOString()).toBe('2026-05-31T00:00:00.000Z');
  });
});

function build(options: { active?: Partial<MentorProfile>[]; mentor?: Partial<MentorProfile> | null } = {}) {
  const mentor: Partial<MentorProfile> | null =
    options.mentor === undefined ? { id: 'm1', userId: 'u1', bio: '', skills: ['a'] } : options.mentor;

  const qb: Record<string, jest.Mock> = {};
  qb.where = jest.fn(() => qb);
  qb.getMany = jest.fn().mockResolvedValue(options.active ?? []);
  const manager = {
    findOne: jest.fn().mockResolvedValue(mentor),
    createQueryBuilder: jest.fn(() => qb),
    save: jest.fn(async (value) => value),
    find: jest.fn(),
  };
  const dataSource = { transaction: (work: (m: unknown) => unknown) => work(manager) };
  const mentors = {
    findOne: jest.fn().mockResolvedValue(mentor),
    save: jest.fn(async (value) => value),
  };
  const pagination = { paginate: jest.fn() };
  const audit = { record: jest.fn() };
  const service = new FeaturedMentorsService(
    mentors as never,
    dataSource as never,
    pagination as never,
    audit as never,
  );
  return { service, manager, mentors, pagination, audit, mentor };
}

describe('FeaturedMentorsService.feature', () => {
  const featuredMentors = (n: number, startOrder = 1): Partial<MentorProfile>[] =>
    Array.from({ length: n }, (_, i) => ({ id: `f${i}`, featuredOrder: startOrder + i }));

  it('features a mentor at the end of the list and audits it', async () => {
    const { service, audit } = build({ active: featuredMentors(2) });
    const result = await service.feature('m1', 'admin');
    expect(result).toMatchObject({ isFeatured: true, featuredOrder: 3 });
    expect(result.featuredAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'mentor.featured', targetId: 'm1' }),
    );
  });

  it('honours an explicit order', async () => {
    const { service } = build({ active: featuredMentors(2) });
    expect((await service.feature('m1', 'admin', 1)).featuredOrder).toBe(1);
  });

  it('enforces the maximum number of featured mentors', async () => {
    const { service, manager, audit } = build({ active: featuredMentors(10) });
    await expect(service.feature('m1', 'admin')).rejects.toMatchObject({ status: 409 });
    expect(manager.save).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('respects FEATURED_MAX', async () => {
    const previous = process.env.FEATURED_MAX;
    process.env.FEATURED_MAX = '2';
    try {
      const { service } = build({ active: featuredMentors(2) });
      await expect(service.feature('m1', 'admin')).rejects.toMatchObject({ status: 409 });
    } finally {
      if (previous === undefined) delete process.env.FEATURED_MAX;
      else process.env.FEATURED_MAX = previous;
    }
  });

  it('rejects already-featured and unknown mentors', async () => {
    const dup = build({ active: [{ id: 'm1', featuredOrder: 1 }] });
    await expect(dup.service.feature('m1', 'admin')).rejects.toMatchObject({ status: 409 });
    const missing = build({ mentor: null });
    await expect(missing.service.feature('m1', 'admin')).rejects.toMatchObject({ status: 404 });
  });
});

describe('FeaturedMentorsService.unfeature', () => {
  it('clears the featured fields and audits it', async () => {
    const { service, audit } = build({
      mentor: { id: 'm1', isFeatured: true, featuredAt: new Date(), featuredOrder: 2 },
    });
    expect(await service.unfeature('m1', 'admin')).toMatchObject({
      isFeatured: false,
      featuredAt: null,
      featuredOrder: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'mentor.unfeatured' }),
    );
  });

  it('rejects mentors that are not featured', async () => {
    const { service } = build({ mentor: { id: 'm1', isFeatured: false } });
    await expect(service.unfeature('m1', 'admin')).rejects.toMatchObject({ status: 409 });
  });
});

describe('FeaturedMentorsService.reorder', () => {
  it('renumbers mentors to match the requested order', async () => {
    const { service, manager } = build();
    manager.find.mockResolvedValue([
      { id: 'a', userId: 'ua', bio: '', skills: null, featuredOrder: 1 },
      { id: 'b', userId: 'ub', bio: '', skills: null, featuredOrder: 2 },
    ]);
    const result = await service.reorder(['b', 'a'], 'admin');
    expect(result.map((card) => [card.id, card.featuredOrder])).toEqual([
      ['b', 1],
      ['a', 2],
    ]);
  });

  it('rejects ids that are not currently featured', async () => {
    const { service, manager } = build();
    manager.find.mockResolvedValue([{ id: 'a' }]);
    await expect(service.reorder(['a', 'ghost'], 'admin')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('FeaturedMentorsService.listFeatured', () => {
  it('returns badge-decorated cards through the pagination service', async () => {
    const { service, mentors, pagination } = build();
    const qb: Record<string, jest.Mock> = {};
    for (const name of ['where', 'orderBy', 'addOrderBy']) qb[name] = jest.fn(() => qb);
    (mentors as unknown as Record<string, unknown>).createQueryBuilder = jest.fn(() => qb);
    const meta = { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrev: false };
    pagination.paginate.mockResolvedValue({
      data: [{ id: 'm1', userId: 'u1', bio: 'b', skills: ['rust'], featuredOrder: 1 }],
      meta,
    });

    const result = await service.listFeatured(1, 20);

    expect(pagination.paginate).toHaveBeenCalledWith(qb, 1, 20);
    expect(qb.where).toHaveBeenCalledWith(
      expect.stringContaining('mentor.isFeatured = true'),
      expect.objectContaining({ cutoff: expect.any(Date) }),
    );
    expect(result.data[0]).toMatchObject({ featured: true, badge: 'Featured', skills: ['rust'] });
    expect(result.meta).toBe(meta);
  });
});

describe('FeaturedMentorsService.expireStale', () => {
  it('clears featuring older than the cutoff and reports the count', async () => {
    const stale = [
      { id: 'm1', isFeatured: true, featuredAt: new Date(), featuredOrder: 1 },
      { id: 'm2', isFeatured: true, featuredAt: new Date(), featuredOrder: 2 },
    ];
    const { service, manager } = build();
    manager.find.mockResolvedValue(stale);

    expect(await service.expireStale(new Date('2026-06-30T00:00:00.000Z'))).toBe(2);
    expect(stale.every((mentor) => !mentor.isFeatured)).toBe(true);
    expect(stale.every((mentor) => mentor.featuredAt === null)).toBe(true);
    expect(stale.every((mentor) => mentor.featuredOrder === null)).toBe(true);
    expect(manager.save).toHaveBeenCalledWith(stale);
  });
});

describe('helpers', () => {
  it('toFeaturedCard exposes a Featured badge', () => {
    expect(
      toFeaturedCard({ id: 'm', userId: 'u', bio: 'b', skills: null, featuredOrder: 4 } as MentorProfile),
    ).toEqual({
      id: 'm',
      userId: 'u',
      bio: 'b',
      skills: [],
      featured: true,
      badge: 'Featured',
      featuredOrder: 4,
    });
  });

  it('prioritizeFeatured ranks unexpired featured mentors first', () => {
    const qb: Record<string, jest.Mock> = {};
    for (const name of ['addSelect', 'setParameter', 'addOrderBy']) qb[name] = jest.fn(() => qb);
    prioritizeFeatured(qb as never, 'mentor');
    expect(qb.addSelect).toHaveBeenCalledWith(
      expect.stringContaining('CASE WHEN mentor.isFeatured = true'),
      'featured_rank',
    );
    expect(qb.addOrderBy).toHaveBeenCalledWith('featured_rank', 'ASC');
  });
});
