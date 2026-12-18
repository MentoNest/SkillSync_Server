import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SearchUsersDto } from './dto/search-users.dto';
import {
  escapeLike,
  SEARCH_CACHE_TTL_SECONDS,
  searchCacheKey,
  UsersSearchService,
} from './users-search.service';

const dtoOf = (input: object) => plainToInstance(SearchUsersDto, input);

describe('SearchUsersDto', () => {
  it('applies defaults', () => {
    const dto = dtoOf({});
    expect(dto).toMatchObject({
      page: 1,
      limit: 20,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
  });

  it('coerces query-string numbers and enforces limits', async () => {
    expect(dtoOf({ page: '3', limit: '50' })).toMatchObject({ page: 3, limit: 50 });
    const errors = await validate(dtoOf({ page: '0', limit: '101' }));
    expect(errors.map((e) => e.property).sort()).toEqual(['limit', 'page']);
  });

  it('rejects unknown roles and sort fields', async () => {
    const errors = await validate(dtoOf({ role: 'ghost', sortBy: 'banana' }));
    expect(errors.map((e) => e.property).sort()).toEqual(['role', 'sortBy']);
  });
});

describe('escapeLike', () => {
  it('escapes wildcard characters', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });
});

describe('UsersSearchService', () => {
  function setup(rows: unknown[] = [], total = 0, cached: string | null = null) {
    const qb: Record<string, jest.Mock> = {};
    for (const name of [
      'leftJoinAndSelect',
      'where',
      'innerJoin',
      'andWhere',
      'orderBy',
      'addOrderBy',
      'skip',
      'take',
    ]) {
      qb[name] = jest.fn(() => qb);
    }
    qb.getManyAndCount = jest.fn().mockResolvedValue([rows, total]);
    const users = { createQueryBuilder: jest.fn(() => qb) };
    const redis = { get: jest.fn().mockResolvedValue(cached), set: jest.fn() };
    return {
      qb,
      redis,
      service: new UsersSearchService(users as never, redis as never),
    };
  }

  it('paginates and reports totals', async () => {
    const { service, qb } = setup([], 45);
    const result = await service.search(dtoOf({ page: '2', limit: '20' }));
    expect(qb.skip).toHaveBeenCalledWith(20);
    expect(qb.take).toHaveBeenCalledWith(20);
    expect(result.meta).toEqual({ total: 45, page: 2, limit: 20, totalPages: 3 });
  });

  it('filters by role, partial display name (ILIKE) and skill', async () => {
    const { service, qb } = setup();
    await service.search(dtoOf({ role: 'mentor', search: '50%', skill: 'Rust' }));
    expect(qb.innerJoin).toHaveBeenCalledWith(
      'user.roles',
      'roleFilter',
      'roleFilter.name = :role',
      { role: 'mentor' },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('user.displayName ILIKE :search', {
      search: '%50\\%%',
    });
    expect(qb.andWhere).toHaveBeenCalledWith(
      expect.stringContaining('string_to_array'),
      { skill: 'Rust' },
    );
  });

  it('rejects rating sort outside mentor context', async () => {
    const { service } = setup();
    await expect(
      service.search(dtoOf({ sortBy: 'rating' })),
    ).rejects.toMatchObject({ status: 400 });
    const mentorSearch = setup();
    await mentorSearch.service.search(dtoOf({ role: 'mentor', sortBy: 'rating' }));
    expect(mentorSearch.qb.orderBy).toHaveBeenCalledWith('mentor.averageRating', 'DESC');
  });

  it('prioritises verified mentors when asked', async () => {
    const { service, qb } = setup();
    await service.search(dtoOf({ role: 'mentor', verifiedFirst: 'true' }));
    expect(qb.orderBy).toHaveBeenCalledWith('mentor.isVerified', 'DESC', 'NULLS LAST');
    expect(qb.addOrderBy).toHaveBeenCalledWith('user.createdAt', 'DESC');
  });

  it('hides contact details from non-admins and caches for 1 minute', async () => {
    const row = {
      id: 'u1',
      displayName: 'Ada',
      email: 'ada@example.com',
      walletAddress: 'GWALLET',
      roles: [{ name: 'mentor' }],
      createdAt: new Date(),
    };
    const { service, redis } = setup([row], 1);
    const result = await service.search(dtoOf({}));
    expect(JSON.stringify(result)).not.toContain('ada@example.com');
    expect(JSON.stringify(result)).not.toContain('GWALLET');
    expect(redis.set).toHaveBeenCalledWith(
      searchCacheKey(dtoOf({})),
      expect.any(String),
      SEARCH_CACHE_TTL_SECONDS,
    );
  });

  it('exposes email and wallet to admins and skips the cache', async () => {
    const row = {
      id: 'u1',
      displayName: 'Ada',
      email: 'ada@example.com',
      walletAddress: 'GWALLET',
      roles: [],
      createdAt: new Date(),
    };
    const { service, redis } = setup([row], 1);
    const result = await service.search(dtoOf({}), true);
    expect(result.data[0]).toMatchObject({
      email: 'ada@example.com',
      walletAddress: 'GWALLET',
    });
    expect(redis.get).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('serves cached results without querying', async () => {
    const cached = JSON.stringify({ data: [], meta: { total: 0 } });
    const { service, qb } = setup([], 0, cached);
    await service.search(dtoOf({}));
    expect(qb.getManyAndCount).not.toHaveBeenCalled();
  });
});
