export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface PaginationLinks {
  first: string;
  prev: string | null;
  next: string | null;
  last: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginationMeta;
  links?: PaginationLinks;
}

export interface CursorMeta {
  limit: number;
  hasNext: boolean;
  /** Pass back as `cursor` to fetch the next page; null on the last page. */
  nextCursor: string | null;
}

export interface CursorResponse<T> {
  data: T[];
  meta: CursorMeta;
}
