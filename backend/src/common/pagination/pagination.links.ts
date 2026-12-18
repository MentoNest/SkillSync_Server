import { PaginationLinks, PaginationMeta } from './pagination.types';

/**
 * Builds first/prev/next/last links, keeping every other query parameter.
 * `basePath` is the path without a query string (e.g. `/api/v1/mentors/featured`).
 */
export function buildPaginationLinks(
  basePath: string,
  query: Record<string, string | number | undefined>,
  meta: PaginationMeta,
): PaginationLinks {
  const link = (page: number) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && key !== 'page' && key !== 'limit') {
        params.set(key, String(value));
      }
    }
    params.set('page', String(page));
    params.set('limit', String(meta.limit));
    return `${basePath}?${params.toString()}`;
  };

  const last = Math.max(meta.totalPages, 1);
  return {
    first: link(1),
    prev: meta.hasPrev ? link(Math.min(meta.page - 1, last)) : null,
    next: meta.hasNext ? link(meta.page + 1) : null,
    last: link(last),
  };
}
