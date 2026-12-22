import { decodeCursor, encodeCursor } from './cursor';
import { buildPaginationLinks } from './pagination.links';
import {
  buildMeta,
  defaultMaxLimit,
  normalizePaging,
  PaginationService,
} from './pagination.service';

describe('normalizePaging', () => {
  it('applies defaults', () => {
    expect(normalizePaging(undefined, undefined)).toEqual({ page: 1, limit: 20 });
  });

  it('clamps limit to the configured maximum', () => {
    expect(normalizePaging(1, 1000)).toEqual({ page: 1, limit: 100 });
    expect(normalizePaging(1, 1000, 50).limit).toBe(50);
  });

  it.each([
    [0, 10],
    [-1, 10],
    [1.5, 10],
    [Number.NaN, 10],
    [1, 0],
    [1, -5],
    [1, 2.5],
    [1, Number.NaN],
  ])('rejects page=%p limit=%p', (page, limit) => {
    expect(() => normalizePaging(page, limit)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  it('reads the max from PAGINATION_MAX_LIMIT', () => {
    expect(defaultMaxLimit({ PAGINATION_MAX_LIMIT: '25' })).toBe(25);
    expect(defaultMaxLimit({ PAGINATION_MAX_LIMIT: 'abc' })).toBe(100);
    expect(defaultMaxLimit({})).toBe(100);
  });
});

describe('buildMeta', () => {
  it('computes totals and neighbours', () => {
    expect(buildMeta(2, 10, 25)).toEqual({
      page: 2,
      limit: 10,
      total: 25,
      totalPages: 3,
      hasNext: true,
      hasPrev: true,
    });
  });

  it('handles an empty result set', () => {
    expect(buildMeta(1, 10, 0)).toMatchObject({
      totalPages: 0,
      hasNext: false,
      hasPrev: false,
    });
  });

  it('handles a page beyond the end', () => {
    expect(buildMeta(9, 10, 25)).toMatchObject({ hasNext: false, hasPrev: true });
  });
});

describe('PaginationService.paginate', () => {
  const service = new PaginationService();

  it('paginates a query builder with skip/take and counts', async () => {
    const qb: Record<string, jest.Mock> = {};
    qb.skip = jest.fn(() => qb);
    qb.take = jest.fn(() => qb);
    qb.getManyAndCount = jest.fn().mockResolvedValue([[{ id: 1 }], 41]);

    const result = await service.paginate(qb as never, 3, 10);

    expect(qb.skip).toHaveBeenCalledWith(20);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(result.meta).toMatchObject({ page: 3, total: 41, totalPages: 5, hasNext: true });
    expect(result.links).toBeUndefined();
  });

  it('paginates a repository with extra find options and links', async () => {
    const repo = {
      createQueryBuilder: jest.fn(),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    const result = await service.paginate(repo as never, 1, 5, {
      find: { where: { active: true } },
      links: { basePath: '/things', query: { q: 'x' } },
    });
    expect(repo.findAndCount).toHaveBeenCalledWith({
      where: { active: true },
      skip: 0,
      take: 5,
    });
    expect(result.links?.first).toBe('/things?q=x&page=1&limit=5');
  });

  it('returns an empty page with accurate meta beyond the last page', async () => {
    const repo = {
      createQueryBuilder: jest.fn(),
      findAndCount: jest.fn().mockResolvedValue([[], 25]),
    };
    const result = await service.paginate(repo as never, 99, 10);
    expect(result.data).toEqual([]);
    expect(result.meta).toMatchObject({ total: 25, hasNext: false, hasPrev: true });
  });

  it('rejects negative pages and invalid limits before querying', async () => {
    const repo = { createQueryBuilder: jest.fn(), findAndCount: jest.fn() };
    await expect(service.paginate(repo as never, -1, 10)).rejects.toMatchObject({
      status: 400,
    });
    await expect(service.paginate(repo as never, 1, 0)).rejects.toMatchObject({
      status: 400,
    });
    expect(repo.findAndCount).not.toHaveBeenCalled();
  });
});

describe('PaginationService.paginateCursor', () => {
  const service = new PaginationService();
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `${100 - i}` }));

  function qbReturning(result: unknown[]) {
    const qb: Record<string, jest.Mock> = {};
    qb.andWhere = jest.fn(() => qb);
    qb.orderBy = jest.fn(() => qb);
    qb.take = jest.fn(() => qb);
    qb.getMany = jest.fn().mockResolvedValue(result);
    return qb;
  }

  it('returns a next cursor when more rows exist', async () => {
    const qb = qbReturning(rows(4));
    const result = await service.paginateCursor(qb as never, {
      alias: 'm',
      column: 'id',
      limit: 3,
    });
    expect(qb.take).toHaveBeenCalledWith(4);
    expect(result.data).toHaveLength(3);
    expect(result.meta).toEqual({
      limit: 3,
      hasNext: true,
      nextCursor: encodeCursor('98'),
    });
  });

  it('has no next cursor on the last page', async () => {
    const qb = qbReturning(rows(2));
    const result = await service.paginateCursor(qb as never, {
      alias: 'm',
      column: 'id',
      limit: 3,
    });
    expect(result.meta).toEqual({ limit: 3, hasNext: false, nextCursor: null });
  });

  it('applies the cursor in the sort direction', async () => {
    const qb = qbReturning([]);
    await service.paginateCursor(qb as never, {
      alias: 'm',
      column: 'id',
      order: 'ASC',
      cursor: encodeCursor('50'),
    });
    expect(qb.andWhere).toHaveBeenCalledWith('m.id > :cursorValue', {
      cursorValue: '50',
    });
  });

  it('rejects malformed cursors', async () => {
    const qb = qbReturning([]);
    await expect(
      service.paginateCursor(qb as never, { alias: 'm', column: 'id', cursor: '!!!' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(() => decodeCursor('')).toThrow();
  });
});

describe('buildPaginationLinks', () => {
  it('builds first/prev/next/last and keeps other params', () => {
    const links = buildPaginationLinks('/mentors', { skill: 'rust', page: 2 }, buildMeta(2, 10, 35));
    expect(links).toEqual({
      first: '/mentors?skill=rust&page=1&limit=10',
      prev: '/mentors?skill=rust&page=1&limit=10',
      next: '/mentors?skill=rust&page=3&limit=10',
      last: '/mentors?skill=rust&page=4&limit=10',
    });
  });

  it('omits prev/next at the edges', () => {
    const first = buildPaginationLinks('/m', {}, buildMeta(1, 10, 10));
    expect(first.prev).toBeNull();
    expect(first.next).toBeNull();
    expect(buildPaginationLinks('/m', {}, buildMeta(1, 10, 0)).last).toBe(
      '/m?page=1&limit=10',
    );
  });
});
