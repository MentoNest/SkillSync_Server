import { BadRequestException, Injectable } from '@nestjs/common';
import {
  FindManyOptions,
  ObjectLiteral,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { decodeCursor, encodeCursor } from './cursor';
import { buildPaginationLinks } from './pagination.links';
import {
  CursorResponse,
  PaginatedResponse,
  PaginationMeta,
} from './pagination.types';

export const DEFAULT_PAGE_SIZE = 20;

export function defaultMaxLimit(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.PAGINATION_MAX_LIMIT);
  return Number.isInteger(value) && value > 0 ? value : 100;
}

export interface PaginateOptions<T extends ObjectLiteral> {
  /** Overrides `PAGINATION_MAX_LIMIT` (default 100). */
  maxLimit?: number;
  /** Extra `find` options when paginating a repository. */
  find?: Omit<FindManyOptions<T>, 'skip' | 'take'>;
  /** When set, `links` (first/prev/next/last) are added to the response. */
  links?: { basePath: string; query?: Record<string, string | number | undefined> };
}

export interface CursorOptions {
  /** Query-builder alias of the entity. */
  alias: string;
  /** Unique, indexed, sortable column used as the keyset (e.g. `createdAt`, `id`). */
  column: string;
  order?: 'ASC' | 'DESC';
  cursor?: string;
  limit?: number;
  maxLimit?: number;
}

/** Page and limit must be positive integers; anything else is a client error. */
export function normalizePaging(
  page: number | undefined,
  limit: number | undefined,
  maxLimit = defaultMaxLimit(),
): { page: number; limit: number } {
  const resolvedPage = page ?? 1;
  const resolvedLimit = limit ?? DEFAULT_PAGE_SIZE;
  if (!Number.isInteger(resolvedPage) || resolvedPage < 1) {
    throw new BadRequestException('page must be a positive integer');
  }
  if (!Number.isInteger(resolvedLimit) || resolvedLimit < 1) {
    throw new BadRequestException('limit must be a positive integer');
  }
  return { page: resolvedPage, limit: Math.min(resolvedLimit, maxLimit) };
}

export function buildMeta(page: number, limit: number, total: number): PaginationMeta {
  const totalPages = Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

@Injectable()
export class PaginationService {
  /**
   * Offset/limit pagination over a QueryBuilder or a Repository. A page past
   * the end returns an empty `data` array with accurate `meta`.
   */
  async paginate<T extends ObjectLiteral>(
    source: SelectQueryBuilder<T> | Repository<T>,
    page?: number,
    limit?: number,
    options: PaginateOptions<T> = {},
  ): Promise<PaginatedResponse<T>> {
    const paging = normalizePaging(page, limit, options.maxLimit);
    const skip = (paging.page - 1) * paging.limit;

    const [data, total] =
      'createQueryBuilder' in source
        ? await source.findAndCount({ ...options.find, skip, take: paging.limit })
        : await source.skip(skip).take(paging.limit).getManyAndCount();

    const meta = buildMeta(paging.page, paging.limit, total);
    return {
      data,
      meta,
      ...(options.links && {
        links: buildPaginationLinks(options.links.basePath, options.links.query ?? {}, meta),
      }),
    };
  }

  /**
   * Keyset pagination for large datasets: no OFFSET scan and no COUNT.
   * Fetches `limit + 1` rows to know whether another page exists.
   */
  async paginateCursor<T extends ObjectLiteral>(
    qb: SelectQueryBuilder<T>,
    options: CursorOptions,
  ): Promise<CursorResponse<T>> {
    const { limit } = normalizePaging(1, options.limit, options.maxLimit);
    const order = options.order ?? 'DESC';
    const column = `${options.alias}.${options.column}`;

    if (options.cursor) {
      qb.andWhere(`${column} ${order === 'ASC' ? '>' : '<'} :cursorValue`, {
        cursorValue: decodeCursor(options.cursor),
      });
    }
    const rows = await qb.orderBy(column, order).take(limit + 1).getMany();

    const hasNext = rows.length > limit;
    const data = hasNext ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1] as Record<string, unknown> | undefined;
    const lastValue = last?.[options.column] as string | number | Date | undefined;

    return {
      data,
      meta: {
        limit,
        hasNext,
        nextCursor: hasNext && lastValue !== undefined ? encodeCursor(lastValue) : null,
      },
    };
  }
}
